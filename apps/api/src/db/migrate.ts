import { env } from '../core/env.ts';
import { connect } from './client.ts';
import { migrateDb } from './migrate-db.ts';

const { db, raw, close } = connect(env.DATABASE_FILE);
migrateDb(db, raw); close();
console.log('قاعدة البيانات جاهزة');
