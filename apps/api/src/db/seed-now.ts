import { env } from '../core/env.ts';
import { openStorage, ScryptHasher } from '../adapters/index.ts';
import { connect } from './client.ts';
import { migrateDb } from './migrate-db.ts';
import { seed } from './seed.ts';

const { db, raw, close } = connect(env.DATABASE_FILE);
migrateDb(db, raw);
if (!(await seed(db, openStorage(env).storage, new ScryptHasher()))) console.log('في يوزرات موجودة، ومفيش حاجة اتغيرت');
close();
