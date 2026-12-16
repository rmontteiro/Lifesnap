// Manual Jest mock for react-native-sqlite-storage (native module is not
// available in the node test environment).
const SQLite = {
  enablePromise: jest.fn(),
  openDatabase: jest.fn(async () => ({
    executeSql: jest.fn(async () => [
      { rows: { length: 0, item: () => ({}) } },
    ]),
    transaction: jest.fn((fn) => fn({ executeSql: jest.fn(async () => [[{ rows: { length: 0, item: () => ({}) } }]]) })),
    close: jest.fn(async () => undefined),
  })),
};

module.exports = SQLite;
