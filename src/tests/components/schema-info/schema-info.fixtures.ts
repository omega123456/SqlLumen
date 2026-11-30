import type {
  ColumnInfo,
  IndexInfo,
  SchemaInfoResponse,
  TableMetadata,
} from '../../../types/schema'

export const SECOND_ORDINAL_POSITION = 2
export const THIRD_ORDINAL_POSITION = 3
export const SMALL_INDEX_BYTES = 512
export const SMALL_TABLE_ROWS = 100

export const DEFAULT_COLUMN_INFO: ColumnInfo = {
  name: 'id',
  dataType: 'bigint',
  nullable: false,
  columnKey: '',
  defaultValue: null,
  extra: '',
  ordinalPosition: 1,
}

export const DEFAULT_INDEX_INFO: IndexInfo = {
  name: 'PRIMARY',
  indexType: 'BTREE',
  cardinality: 1000,
  columns: ['id'],
  isVisible: true,
  isUnique: true,
}

export const DEFAULT_TABLE_METADATA: TableMetadata = {
  engine: 'InnoDB',
  collation: 'utf8mb4_general_ci',
  autoIncrement: 101,
  createTime: '2023-01-01',
  tableRows: 1000,
  dataLength: 16384,
  indexLength: 8192,
}

export const METADATA_CARD_DEFAULT: TableMetadata = {
  ...DEFAULT_TABLE_METADATA,
  autoIncrement: 1001,
  createTime: '2023-01-15T00:00:00',
}

export const STATS_ROW_DEFAULT_METADATA: TableMetadata = {
  ...DEFAULT_TABLE_METADATA,
  tableRows: 45000,
  dataLength: 1048576,
  indexLength: 524288,
}

export const DEFAULT_SCHEMA_INFO_RESPONSE: SchemaInfoResponse = {
  columns: [
    {
      name: 'id',
      dataType: 'bigint',
      nullable: false,
      columnKey: 'PRI',
      defaultValue: null,
      extra: 'auto_increment',
      ordinalPosition: 1,
    },
    {
      name: 'name',
      dataType: 'varchar',
      nullable: false,
      columnKey: '',
      defaultValue: null,
      extra: '',
      ordinalPosition: 2,
    },
  ],
  indexes: [DEFAULT_INDEX_INFO],
  foreignKeys: [],
  ddl: 'CREATE TABLE `users` (`id` bigint NOT NULL)',
  metadata: DEFAULT_TABLE_METADATA,
}
