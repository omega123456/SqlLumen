export const MALFORMED_SCHEMA_METADATA = {
  databases: ['valid_db', '', '   '],
  tables: {
    valid_db: [
      { name: 'users', engine: 'InnoDB', charset: 'utf8mb4', rowCount: 100, dataSize: 1024 },
      {
        name: ' leading_space_table',
        engine: 'InnoDB',
        charset: 'utf8mb4',
        rowCount: 10,
        dataSize: 256,
      },
      { name: '', engine: 'InnoDB', charset: 'utf8mb4', rowCount: 0, dataSize: 0 },
      { name: '   ', engine: 'InnoDB', charset: 'utf8mb4', rowCount: 0, dataSize: 0 },
      null,
    ],
    '': [{ name: 'ghost_table', engine: 'InnoDB', charset: 'utf8mb4', rowCount: 0, dataSize: 0 }],
    invalid_container: null,
  },
  columns: {
    'valid_db.users': [
      { name: 'id', dataType: 'int' },
      { name: ' leading_space_column', dataType: 'varchar' },
      { name: '', dataType: 'varchar' },
      { name: '   ', dataType: 'varchar' },
      undefined,
    ],
    '.': [{ name: '', dataType: 'varchar' }],
    'valid_db.': [{ name: 'broken', dataType: 'varchar' }],
    'broken.container': null,
  },
  routines: {
    valid_db: [
      { name: 'get_users', routineType: 'FUNCTION' },
      { name: ' leading_space_routine', routineType: 'FUNCTION' },
      { name: '', routineType: 'FUNCTION' },
      { name: '   ', routineType: 'FUNCTION' },
      null,
    ],
    '': [{ name: 'ghost_routine', routineType: 'PROCEDURE' }],
    invalid_container: null,
  },
  views: {
    valid_db: [{ name: 'active_users' }, { name: '' }, null],
    '': [{ name: 'ghost_view' }],
    invalid_container: null,
  },
  triggers: {
    valid_db: [{ name: 'before_insert_users' }, { name: '   ' }, null],
    '': [{ name: 'ghost_trigger' }],
    invalid_container: null,
  },
  foreignKeys: {},
  indexes: {},
}

export const EXPECTED_SANITIZED_TABLES = {
  valid_db: [
    { name: 'users', engine: 'InnoDB', charset: 'utf8mb4', rowCount: 100, dataSize: 1024 },
    {
      name: ' leading_space_table',
      engine: 'InnoDB',
      charset: 'utf8mb4',
      rowCount: 10,
      dataSize: 256,
    },
  ],
}

export const EXPECTED_SANITIZED_COLUMNS = {
  'valid_db.users': [
    { name: 'id', dataType: 'int' },
    { name: ' leading_space_column', dataType: 'varchar' },
  ],
}

export const EXPECTED_SANITIZED_VIEWS = {
  valid_db: [{ name: 'active_users' }],
}

export const EXPECTED_SANITIZED_ROUTINES = {
  valid_db: [
    { name: 'get_users', routineType: 'FUNCTION' },
    { name: ' leading_space_routine', routineType: 'FUNCTION' },
  ],
}

export const EXPECTED_SANITIZED_TRIGGERS = {
  valid_db: [{ name: 'before_insert_users' }],
}

export const USERS_TABLE_META = {
  name: 'users',
  engine: 'InnoDB',
  charset: 'utf8mb4',
  rowCount: 100,
  dataSize: 1024,
}

export const ORDERS_TABLE_META = {
  name: 'orders',
  engine: 'InnoDB',
  charset: 'utf8mb4',
  rowCount: 200,
  dataSize: 2048,
}

export const OLD_TABLE_META = {
  name: 'old_table',
  engine: 'InnoDB',
  charset: 'utf8mb4',
  rowCount: 10,
  dataSize: 100,
}

export const NEW_TABLE_META = {
  name: 'new_table',
  engine: 'InnoDB',
  charset: 'utf8mb4',
  rowCount: 50,
  dataSize: 500,
}

export const EVENT_OLD_TABLE_META = {
  name: 'old_table',
  engine: 'InnoDB',
  charset: 'utf8mb4',
  rowCount: 1,
  dataSize: 1,
}

export const EVENT_NEW_TABLE_META = {
  name: 'new_table',
  engine: 'InnoDB',
  charset: 'utf8mb4',
  rowCount: 2,
  dataSize: 2,
}

export const SEARCHABLE_USERS_TABLE_META = {
  name: 'users',
  engine: 'InnoDB',
  charset: 'utf8mb4',
  rowCount: 10,
  dataSize: 100,
}
