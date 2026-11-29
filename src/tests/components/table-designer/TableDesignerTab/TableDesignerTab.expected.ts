export const APPLY_REGENERATE_DDL_REQUEST = {
  request: {
    originalSchema: null,
    currentSchema: {
      tableName: '',
      columns: [],
      indexes: [],
      foreignKeys: [],
      properties: {
        engine: 'InnoDB',
        charset: 'utf8mb4',
        collation: 'utf8mb4_unicode_ci',
        autoIncrement: null,
        rowFormat: 'DEFAULT',
        comment: '',
      },
    },
    database: 'app_db',
    mode: 'alter',
  },
}
