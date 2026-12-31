//! Keep the application logo inline. No remote fonts, tracking or images.
use crate::error::ApiError;
use lettre::message::{Attachment, MultiPart, SinglePart, header::ContentType};

const LOGO: &[u8] = include_bytes!("../../../wallitor-gui/src-tauri/icons/128x128.png");
const CID: &str = "logo@wallitor.cast1e.top";

pub(super) struct Notification<'a> {
    pub subject: &'static str,
    title: &'static str,
    description: &'static str,
    english: &'static str,
    code: Option<&'a str>,
}

impl<'a> Notification<'a> {
    pub fn verification(purpose: &str, code: &'a str) -> Result<Self, ApiError> {
        // Only fixed copy and validated digits can enter the HTML template.
        if code.len() != 8 || !code.bytes().all(|b| b.is_ascii_digit()) {
            return Err(ApiError::InvalidCode);
        }
        let (subject, title, description, english) = match purpose {
            "register" => (
                "Wallitor · 注册验证码",
                "验证你的邮箱",
                "欢迎来到 Wallitor 创意工坊。请在注册页面输入下方验证码。",
                "Enter this code on the registration page to verify your email.",
            ),
            "reset" => (
                "Wallitor · 重置密码验证码",
                "重置你的密码",
                "请在找回密码页面输入下方验证码，然后设置新密码。",
                "Enter this code on the recovery page to reset your password.",
            ),
            "bind" => (
                "Wallitor · 绑定邮箱验证码",
                "确认绑定邮箱",
                "请在绑定邮箱页面输入下方验证码。绑定后，你可以通过此邮箱找回密码。",
                "Enter this code to link this email address to your account for password recovery.",
            ),
            _ => return Err(ApiError::InvalidEmail),
        };
        Ok(Self {
            subject,
            title,
            description,
            english,
            code: Some(code),
        })
    }

    pub fn smtp_test() -> Self {
        Self {
            subject: "Wallitor · SMTP 发信测试",
            title: "测试邮件已送达",
            description: "创意工坊已通过当前 SMTP 配置向此邮箱成功发信。",
            english: "Your SMTP settings successfully delivered this test email.",
            code: None,
        }
    }

    fn render(&self) -> (String, String) {
        let (highlight, hint, warning, english_hint) = match self.code {
            Some(code) => (
                code,
                "验证码 · 10 分钟内有效",
                "请勿将验证码告诉任何人。如果不是你本人操作，请忽略这封邮件。",
                "It expires in 10 minutes. Do not share it. If you did not request this, ignore this email.",
            ),
            None => (
                "SMTP",
                "发信测试通过",
                "这是一封配置测试邮件，无需进行任何操作。",
                "No action is required.",
            ),
        };
        let text = format!(
            "Wallitor · 创意工坊\n\n{}\n{}\n\n{hint}\n{highlight}\n\n{warning}\n\n{} {english_hint}\n\n此邮件由 Wallitor 自动发送，请勿回复。",
            self.title, self.description, self.english
        );
        let html = format!(
            include_str!("template.html"),
            cid = CID,
            subject = self.subject,
            title = self.title,
            description = self.description,
            hint = hint,
            highlight = highlight,
            warning = warning,
            english = self.english,
            english_hint = english_hint
        );
        (text, html)
    }

    pub fn body(&self) -> MultiPart {
        let (text, html) = self.render();
        let logo = Attachment::new_inline(CID.into()).body(
            LOGO.to_vec(),
            ContentType::parse("image/png").expect("PNG content type"),
        );
        MultiPart::alternative()
            .singlepart(SinglePart::plain(text))
            .multipart(
                MultiPart::related()
                    .singlepart(SinglePart::html(html))
                    .singlepart(logo),
            )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn confirmation_emails_have_matching_content_without_codes_in_subjects() {
        for purpose in ["register", "reset", "bind"] {
            let code = "00123456";
            let note = Notification::verification(purpose, code).unwrap();
            let (plain, html) = note.render();
            assert!(!note.subject.contains(code));
            assert_eq!(plain.matches(code).count(), 1);
            assert_eq!(html.matches(code).count(), 1);
            assert!(html.contains("cid:logo@wallitor.cast1e.top"));
            assert!(html.contains("10 分钟"));
            assert!(!html.contains("https://"));
        }
        assert!(Notification::verification("register", "<script>").is_err());
        assert!(Notification::verification("other", "12345678").is_err());
        assert!(!Notification::smtp_test().render().1.contains("验证码"));
    }

    #[test]
    #[ignore = "writes sample HTML previews to .local/mail-preview"]
    fn save_preview() {
        let dir = std::path::Path::new(".local/mail-preview");
        std::fs::create_dir_all(dir).unwrap();
        std::fs::write(dir.join("logo.png"), LOGO).unwrap();
        for name in ["register", "reset", "bind", "smtp"] {
            let note = if name == "smtp" {
                Notification::smtp_test()
            } else {
                Notification::verification(name, "02861475").unwrap()
            };
            std::fs::write(
                dir.join(format!("{name}.html")),
                note.render().1.replace(&format!("cid:{CID}"), "logo.png"),
            )
            .unwrap();
        }
    }
}
