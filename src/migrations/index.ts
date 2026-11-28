import * as migration_20261128_023601_initial from './20261128_023601_initial';

export const migrations = [
  {
    up: migration_20261128_023601_initial.up,
    down: migration_20261128_023601_initial.down,
    name: '20261128_023601_initial'
  },
];
