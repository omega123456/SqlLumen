import type { ConnectionFormData } from '../../types/connection'

export const SAMPLE_FORM_DATA: ConnectionFormData = {
  name: 'Test DB',
  host: 'localhost',
  port: 3306,
  username: 'root',
  password: 'secret',
  defaultDatabase: 'mydb',
  sslMode: 'disabled',
  sslCaPath: null,
  sslCertPath: null,
  sslKeyPath: null,
  color: null,
  groupId: null,
  readOnly: false,
  connectTimeoutSecs: 10,
  keepaliveIntervalSecs: 60,
}

export const SUCCESSFUL_TEST_RESULT = {
  success: true,
  serverVersion: '8.0.35',
  authMethod: 'mysql_native_password',
  sslStatus: 'Not using SSL',
  connectionTimeMs: 42,
  errorMessage: null,
}
