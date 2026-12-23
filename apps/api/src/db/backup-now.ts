import { env } from '../core/env.ts';
import { connect } from './client.ts';
import { backup } from './backup.ts';

const { raw, close } = connect(env.DATABASE_FILE);
console.log('النسخة اتحفظت في', await backup(raw, env.DATABASE_FILE, { force: true }));
close();
