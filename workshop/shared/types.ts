// Shared public catalog projection. Both apps build independently, without the other app's SDK.
export interface WorkshopTag {
  key: string
  label: string
  count: number
}

export interface WorkshopItem {
  id: string
  title: string
  description: string
  author: string
  coverUrl: string
  version: string
  minAppVersion: string
  notes: string
  format: string
  mediaType: 'html' | 'video'
  tags: string[]
  tagKeys: string[]
  downloads: number
  todayDownloads: number
  ratingAverage: number | null
  ratingCount: number
  permissions: string[]
  downloadUrl: string | null
  sha256: string | null
}

export interface WorkshopPage {
  items: WorkshopItem[]
  nextCursor: string | null
}

export interface WorkshopHome {
  day: string
  featured: WorkshopItem[]
  top: WorkshopItem[]
  popular: WorkshopItem[]
  latest: WorkshopItem[]
}
