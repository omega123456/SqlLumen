export const UTF8MB4_UNICODE_CHARSET = {
  charset: 'utf8mb4',
  description: 'UTF-8 Unicode',
  defaultCollation: 'utf8mb4_unicode_ci',
  maxLength: 4,
}

export const TABLE_PROPERTIES_CHARSETS = [
  UTF8MB4_UNICODE_CHARSET,
  {
    charset: 'latin1',
    description: 'cp1252 West European',
    defaultCollation: 'latin1_swedish_ci',
    maxLength: 1,
  },
]
