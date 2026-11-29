export const ORDERS_SNAPSHOT = {
  databases: ['analytics'],
  tables: {
    analytics: [
      {
        name: 'orders',
        engine: 'InnoDB',
        charset: 'utf8mb4',
        rowCount: 0,
        dataSize: 0,
      },
    ],
  },
  views: {},
  columns: {
    'analytics.orders': [
      { name: 'id', dataType: 'BIGINT' },
      { name: 'shipping_amount', dataType: 'DECIMAL(12,2)' },
    ],
  },
  routines: {},
  triggers: {},
  foreignKeys: {},
  indexes: {},
}

export const USERS_OBJECTS_SNAPSHOT = {
  databases: ['analytics'],
  tables: {
    analytics: [
      {
        name: 'users',
        engine: 'InnoDB',
        charset: 'utf8mb4',
        rowCount: 0,
        dataSize: 0,
      },
    ],
  },
  views: { analytics: [{ name: 'user_rollup' }] },
  columns: {},
  routines: { analytics: [{ name: 'sync_users', routineType: 'PROCEDURE' }] },
  triggers: { analytics: [{ name: 'users_after_insert' }] },
  foreignKeys: {},
  indexes: {},
}

export const MULTI_DB_USERS_SNAPSHOT = {
  databases: ['analytics', 'app_main'],
  tables: {
    analytics: [{ name: 'users', engine: 'InnoDB', charset: 'utf8mb4', rowCount: 0, dataSize: 0 }],
    app_main: [{ name: 'users', engine: 'InnoDB', charset: 'utf8mb4', rowCount: 0, dataSize: 0 }],
  },
  views: {},
  columns: {},
  routines: {},
  triggers: {},
  foreignKeys: {},
  indexes: {},
}

export const SINGLE_DB_USERS_SNAPSHOT = {
  databases: ['analytics'],
  tables: {
    analytics: [{ name: 'users', engine: 'InnoDB', charset: 'utf8mb4', rowCount: 0, dataSize: 0 }],
  },
  views: {},
  columns: {},
  routines: {},
  triggers: {},
  foreignKeys: {},
  indexes: {},
}

export const EMPTY_ANALYTICS_SNAPSHOT = {
  databases: ['analytics'],
  tables: { analytics: [] },
  views: {},
  columns: {},
  routines: {},
  triggers: {},
  foreignKeys: {},
  indexes: {},
}
