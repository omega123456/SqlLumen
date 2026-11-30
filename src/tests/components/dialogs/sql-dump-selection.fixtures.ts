import type { ExportableDatabase } from '../../../lib/sql-dump-commands'

export const SHOP_EXPORTABLE_DATABASE: ExportableDatabase = {
  name: 'shop',
  tables: [
    { name: 'orders', objectType: 'table', estimatedRows: 10 },
    { name: 'customers', objectType: 'table', estimatedRows: 5 },
  ],
}
