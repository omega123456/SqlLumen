export const READY_CACHE = {
  status: 'ready' as const,
  databases: ['app_db', 'analytics_db'],
  tables: {
    app_db: [
      { name: 'users', engine: 'InnoDB', charset: 'utf8mb4', rowCount: 1000, dataSize: 1048576 },
      { name: 'products', engine: 'InnoDB', charset: 'utf8mb4', rowCount: 500, dataSize: 524288 },
    ],
    analytics_db: [
      {
        name: 'events',
        engine: 'InnoDB',
        charset: 'utf8mb4',
        rowCount: 50000,
        dataSize: 10485760,
      },
    ],
  },
  columns: {
    'app_db.users': [
      { name: 'id', dataType: 'int' },
      { name: 'email', dataType: 'varchar(255)' },
      { name: 'name', dataType: 'varchar(100)' },
    ],
    'app_db.products': [
      { name: 'id', dataType: 'int' },
      { name: 'title', dataType: 'varchar(200)' },
    ],
    'analytics_db.events': [
      { name: 'event_id', dataType: 'int' },
      { name: 'event_type', dataType: 'varchar(50)' },
    ],
  },
  routines: {
    app_db: [
      { name: 'get_user_count', routineType: 'FUNCTION' },
      { name: 'sp_cleanup', routineType: 'PROCEDURE' },
    ],
  },
  foreignKeys: {},
  indexes: {},
}

export const READY_CACHE_WITH_SCOPED_OBJECTS = {
  status: 'ready' as const,
  databases: ['app_db', 'analytics_db'],
  tables: {
    app_db: [
      { name: 'users', engine: 'InnoDB', charset: 'utf8mb4', rowCount: 1000, dataSize: 1048576 },
      { name: 'products', engine: 'InnoDB', charset: 'utf8mb4', rowCount: 500, dataSize: 524288 },
      {
        name: 'user_activity_view',
        engine: '',
        charset: 'utf8mb4',
        rowCount: 0,
        dataSize: 0,
      },
    ],
    analytics_db: [
      {
        name: 'events',
        engine: 'InnoDB',
        charset: 'utf8mb4',
        rowCount: 50000,
        dataSize: 10485760,
      },
      {
        name: 'event_rollup_view',
        engine: '',
        charset: 'utf8mb4',
        rowCount: 0,
        dataSize: 0,
      },
    ],
  },
  columns: {
    'app_db.users': [
      { name: 'id', dataType: 'int' },
      { name: 'email', dataType: 'varchar(255)' },
      { name: 'name', dataType: 'varchar(100)' },
    ],
    'app_db.products': [
      { name: 'id', dataType: 'int' },
      { name: 'title', dataType: 'varchar(200)' },
    ],
    'app_db.user_activity_view': [
      { name: 'user_id', dataType: 'int' },
      { name: 'last_seen_at', dataType: 'datetime' },
    ],
    'analytics_db.events': [
      { name: 'event_id', dataType: 'int' },
      { name: 'event_type', dataType: 'varchar(50)' },
    ],
    'analytics_db.event_rollup_view': [
      { name: 'event_total', dataType: 'bigint' },
      { name: 'event_day', dataType: 'date' },
    ],
  },
  routines: {
    app_db: [
      { name: 'get_user_count', routineType: 'FUNCTION' },
      { name: 'sp_cleanup', routineType: 'PROCEDURE' },
    ],
    analytics_db: [
      { name: 'get_event_total', routineType: 'FUNCTION' },
      { name: 'sp_archive_events', routineType: 'PROCEDURE' },
    ],
  },
  foreignKeys: {},
  indexes: {},
}

export const READY_CACHE_WITH_EMPTY_DB = {
  ...READY_CACHE_WITH_SCOPED_OBJECTS,
  databases: [...READY_CACHE_WITH_SCOPED_OBJECTS.databases, 'empty_db'],
  tables: {
    ...READY_CACHE_WITH_SCOPED_OBJECTS.tables,
    empty_db: [],
  },
  routines: {
    ...READY_CACHE_WITH_SCOPED_OBJECTS.routines,
    empty_db: [],
  },
}

export const EMPTY_CACHE = {
  status: 'empty' as const,
  databases: [],
  tables: {},
  columns: {},
  routines: {},
  foreignKeys: {},
  indexes: {},
}

export const MULTI_SCHEMA_CACHE = {
  status: 'ready' as const,
  databases: ['db_alpha', 'db_beta'],
  tables: {
    db_alpha: [
      { name: 'users', engine: 'InnoDB', charset: 'utf8mb4', rowCount: 100, dataSize: 1024 },
    ],
    db_beta: [
      { name: 'users', engine: 'InnoDB', charset: 'utf8mb4', rowCount: 200, dataSize: 2048 },
    ],
  },
  columns: {
    'db_alpha.users': [
      { name: 'alpha_id', dataType: 'int' },
      { name: 'alpha_email', dataType: 'varchar(255)' },
    ],
    'db_beta.users': [
      { name: 'beta_id', dataType: 'int' },
      { name: 'beta_name', dataType: 'varchar(100)' },
    ],
  },
  routines: {},
  foreignKeys: {},
  indexes: {},
}
