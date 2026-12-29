//! A single Windows named pipe scoped to this installation and Windows user.
//! No network listener, argument file, periodic scan, or second library writer.
use super::{response, Command};
use serde_json::Value;
use std::{
    fs::{File, OpenOptions},
    hash::{DefaultHasher, Hash, Hasher},
    io::{self, Read, Write},
    mem::size_of,
    os::windows::{
        fs::OpenOptionsExt,
        io::{AsRawHandle, FromRawHandle, OwnedHandle},
        process::CommandExt,
    },
    path::PathBuf,
    process::Stdio,
    ptr::null_mut,
    thread,
    time::{Duration, Instant},
};
use windows_sys::Win32::{
    Foundation::{
        LocalFree, ERROR_NO_DATA, ERROR_PIPE_BUSY, ERROR_PIPE_CONNECTED, HANDLE,
        INVALID_HANDLE_VALUE,
    },
    Security::{
        Authorization::{
            ConvertSidToStringSidW, ConvertStringSecurityDescriptorToSecurityDescriptorW,
            SDDL_REVISION_1,
        },
        GetTokenInformation, TokenUser, SECURITY_ATTRIBUTES, SECURITY_MAX_SID_SIZE, TOKEN_QUERY,
        TOKEN_USER,
    },
    Storage::FileSystem::{
        FILE_FLAG_FIRST_PIPE_INSTANCE, PIPE_ACCESS_DUPLEX, SECURITY_IDENTIFICATION,
    },
    System::{
        Pipes::{
            ConnectNamedPipe, CreateNamedPipeW, DisconnectNamedPipe, GetNamedPipeServerProcessId,
            PeekNamedPipe, PIPE_REJECT_REMOTE_CLIENTS,
        },
        Threading::{
            GetCurrentProcess, OpenProcess, OpenProcessToken, QueryFullProcessImageNameW,
            PROCESS_QUERY_LIMITED_INFORMATION,
        },
    },
};

const REQUEST_LIMIT: usize = 64 * 1024;
const REPLY_LIMIT: usize = 4 * 1024 * 1024;

fn check(ok: i32) -> io::Result<()> {
    if ok == 0 {
        Err(io::Error::last_os_error())
    } else {
        Ok(())
    }
}

fn user_sid(process: HANDLE) -> io::Result<String> {
    #[repr(C)]
    struct Buffer {
        user: TOKEN_USER,
        sid: [u8; SECURITY_MAX_SID_SIZE as usize],
    }
    let mut data = Buffer {
        user: TOKEN_USER::default(),
        sid: [0; SECURITY_MAX_SID_SIZE as usize],
    };
    let mut token = null_mut();
    let mut sid = null_mut();
    let mut count = 0;
    // SAFETY: token and aligned TOKEN_USER buffer outlive the SID conversion.
    // ConvertSidToStringSidW allocates a zero-terminated string using LocalAlloc.
    unsafe {
        check(OpenProcessToken(process, TOKEN_QUERY, &mut token))?;
        let token = OwnedHandle::from_raw_handle(token);
        check(GetTokenInformation(
            token.as_raw_handle(),
            TokenUser,
            (&mut data as *mut Buffer).cast(),
            size_of::<Buffer>() as u32,
            &mut count,
        ))?;
        check(ConvertSidToStringSidW(data.user.User.Sid, &mut sid))?;
        let mut n = 0;
        while *sid.add(n) != 0 {
            n += 1;
        }
        let text = String::from_utf16_lossy(std::slice::from_raw_parts(sid, n));
        LocalFree(sid.cast());
        Ok(text)
    }
}

fn endpoint() -> io::Result<(String, String)> {
    // SAFETY: the current process pseudo handle is valid and is never closed.
    let sid = user_sid(unsafe { GetCurrentProcess() })?;
    let mut hash = DefaultHasher::new();
    std::env::current_exe()?
        .canonicalize()?
        .to_string_lossy()
        .to_lowercase()
        .hash(&mut hash);
    Ok((
        format!(r"\\.\pipe\Wallitor-v1-{sid}-{:016x}", hash.finish()),
        sid,
    ))
}

fn server(name: &str, sid: &str) -> io::Result<File> {
    let wide = |s: &str| s.encode_utf16().chain([0]).collect::<Vec<_>>();
    let acl = wide(&format!("D:P(A;;GA;;;{sid})"));
    let mut descriptor = null_mut();
    // SAFETY: the security descriptor is copied by CreateNamedPipeW; both
    // strings are zero-terminated and the pipe handle has one owning File.
    unsafe {
        check(ConvertStringSecurityDescriptorToSecurityDescriptorW(
            acl.as_ptr(),
            SDDL_REVISION_1,
            &mut descriptor,
            null_mut(),
        ))?;
        let security = SECURITY_ATTRIBUTES {
            nLength: size_of::<SECURITY_ATTRIBUTES>() as u32,
            lpSecurityDescriptor: descriptor,
            bInheritHandle: 0,
        };
        let handle = CreateNamedPipeW(
            wide(name).as_ptr(),
            PIPE_ACCESS_DUPLEX | FILE_FLAG_FIRST_PIPE_INSTANCE,
            PIPE_REJECT_REMOTE_CLIENTS,
            1,
            65536,
            65536,
            5000,
            &security,
        );
        let result = if handle == INVALID_HANDLE_VALUE {
            Err(io::Error::last_os_error())
        } else {
            Ok(File::from_raw_handle(handle))
        };
        LocalFree(descriptor);
        result
    }
}

fn verify_server(pipe: &File, sid: &str) -> io::Result<()> {
    let mut pid = 0;
    let mut path = vec![0u16; 32768];
    let mut length = path.len() as u32;
    // SAFETY: Win32 fills pid and at most length UTF-16 code units. Failure
    // to identify the server never authorizes sending a path or command.
    unsafe {
        check(GetNamedPipeServerProcessId(pipe.as_raw_handle(), &mut pid))?;
        let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if process.is_null() {
            return Err(io::Error::last_os_error());
        }
        let process = OwnedHandle::from_raw_handle(process);
        check(QueryFullProcessImageNameW(
            process.as_raw_handle(),
            0,
            path.as_mut_ptr(),
            &mut length,
        ))?;
        let actual = PathBuf::from(String::from_utf16_lossy(&path[..length as usize]));
        if user_sid(process.as_raw_handle())? != sid
            || actual.canonicalize()? != std::env::current_exe()?.canonicalize()?
        {
            return Err(io::Error::new(
                io::ErrorKind::PermissionDenied,
                "Unexpected Wallitor process",
            ));
        }
    }
    Ok(())
}

fn send(pipe: &mut File, data: &[u8]) -> io::Result<()> {
    pipe.write_all(&(data.len() as u32).to_le_bytes())?;
    pipe.write_all(data)
}

fn receive(pipe: &mut File, limit: usize, timeout: u64) -> io::Result<Vec<u8>> {
    let deadline = Instant::now() + Duration::from_secs(timeout);
    let mut read = |mut dest: &mut [u8]| -> io::Result<()> {
        while !dest.is_empty() {
            if Instant::now() >= deadline {
                return Err(io::Error::new(
                    io::ErrorKind::TimedOut,
                    "Wallitor did not respond. Check the library before retrying.",
                ));
            }
            let mut available = 0;
            // SAFETY: peek only at the unread byte count of this connected pipe.
            unsafe {
                check(PeekNamedPipe(
                    pipe.as_raw_handle(),
                    null_mut(),
                    0,
                    null_mut(),
                    &mut available,
                    null_mut(),
                ))?;
            }
            if available == 0 {
                thread::sleep(Duration::from_millis(20));
                continue;
            }
            let n = dest.len().min(available as usize);
            pipe.read_exact(&mut dest[..n])?;
            dest = &mut dest[n..];
        }
        Ok(())
    };
    let mut size = [0; 4];
    read(&mut size)?;
    let size = u32::from_le_bytes(size) as usize;
    if size > limit {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "Wallitor message is too large",
        ));
    }
    let mut data = vec![0; size];
    read(&mut data)?;
    Ok(data)
}

pub(super) fn serve(run: impl Fn(Command) -> Value) -> io::Result<()> {
    let (name, sid) = endpoint()?;
    let mut pipe = server(&name, &sid)?;
    loop {
        // SAFETY: synchronous single-instance pipe, no outstanding overlapped operations.
        if unsafe { ConnectNamedPipe(pipe.as_raw_handle(), null_mut()) } == 0 {
            let e = io::Error::last_os_error();
            if e.raw_os_error() == Some(ERROR_NO_DATA as i32) {
                // A client connected and then closed before the accept call.
                unsafe {
                    DisconnectNamedPipe(pipe.as_raw_handle());
                }
                continue;
            }
            if e.raw_os_error() != Some(ERROR_PIPE_CONNECTED as i32) {
                return Err(e);
            }
        }
        if let Ok(data) = receive(&mut pipe, REQUEST_LIMIT, 5) {
            let reply = match serde_json::from_slice(&data) {
                Ok(request) => run(request),
                Err(e) => response(Err(e.to_string())),
            };
            let mut data = reply.to_string();
            if data.len() > REPLY_LIMIT {
                data = response(Err("Reply exceeds the 4 MiB limit".into())).to_string();
            }
            if send(&mut pipe, data.as_bytes()).is_ok() {
                // Wait for a bounded acknowledgement before disconnecting. A
                // synchronous flush may otherwise wait forever for a dead client.
                let _ = receive(&mut pipe, 0, 5);
            }
        }
        unsafe {
            DisconnectNamedPipe(pipe.as_raw_handle());
        }
    }
}

pub(super) fn request(command: &Command) -> io::Result<Value> {
    let data = serde_json::to_vec(command)?;
    if data.len() > REQUEST_LIMIT {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            "Command exceeds the 64 KiB limit",
        ));
    }
    let (name, sid) = endpoint()?;
    let deadline = Instant::now() + Duration::from_secs(30);
    let mut started = false;
    loop {
        match OpenOptions::new()
            .read(true)
            .write(true)
            .security_qos_flags(SECURITY_IDENTIFICATION)
            .open(&name)
        {
            Ok(mut pipe) => {
                verify_server(&pipe, &sid)?;
                send(&mut pipe, &data)?;
                let reply = receive(&mut pipe, REPLY_LIMIT, 180)?;
                let _ = send(&mut pipe, &[]);
                return Ok(serde_json::from_slice(&reply)?);
            }
            Err(e) if e.kind() == io::ErrorKind::NotFound => {
                if !started {
                    // Redirecting stdio alone leaves the CLI's original
                    // inheritable pipe handles open for the tray's lifetime.
                    std::process::Command::new(std::env::current_exe()?)
                        .arg("--tray")
                        .inherit_handles(false)
                        .stdin(Stdio::null())
                        .stdout(Stdio::null())
                        .stderr(Stdio::null())
                        .spawn()?;
                    started = true;
                }
            }
            Err(e) if e.raw_os_error() == Some(ERROR_PIPE_BUSY as i32) => {}
            Err(e) => return Err(e),
        }
        if Instant::now() >= deadline {
            return Err(io::Error::new(
                io::ErrorKind::TimedOut,
                "Wallitor is busy or another installation is running. Run the command with the same executable as the running app.",
            ));
        }
        thread::sleep(Duration::from_millis(100));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn windows_named_pipe_frames_and_bounds() {
        let sid = user_sid(unsafe { GetCurrentProcess() }).unwrap();
        let name = format!(r"\\.\pipe\Wallitor-test-{sid}-{}", std::process::id());
        let mut server = server(&name, &sid).unwrap();
        let mut client = OpenOptions::new()
            .read(true)
            .write(true)
            .security_qos_flags(SECURITY_IDENTIFICATION)
            .open(name)
            .unwrap();
        if unsafe { ConnectNamedPipe(server.as_raw_handle(), null_mut()) } == 0 {
            assert_eq!(
                io::Error::last_os_error().raw_os_error(),
                Some(ERROR_PIPE_CONNECTED as i32)
            );
        }
        send(&mut client, "一帧".as_bytes()).unwrap();
        assert_eq!(receive(&mut server, 32, 3).unwrap(), "一帧".as_bytes());
        send(&mut server, b"ack").unwrap();
        assert_eq!(receive(&mut client, 32, 3).unwrap(), b"ack");
        send(&mut client, b"too long").unwrap();
        assert_eq!(
            receive(&mut server, 2, 3).unwrap_err().kind(),
            io::ErrorKind::InvalidData
        );
    }
}
