export const isTasteSlug = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-z0-9-]+$/.test(value) && value.length <= 200

export const tasteUrl = (board: string, slug: string) => `/assets/${board}/taste/${slug}/index.html`

export const htmlSizes = {
  desktop: [1440, 900], tablet: [834, 1112], mobile: [390, 844], slide: [1920, 1080],
  a4: [1240, 1754], square: [1080, 1080], icon: [1024, 1024],
} as const
