import { useQueryClient } from '@tanstack/react-query';
import { post } from '../lib/api';
import { toast } from './toast';

export const useLogout = () => { const qc = useQueryClient(); return async () => { try { await post('/auth/logout'); qc.clear(); location.assign('/'); } catch (e) { toast((e as Error).message, true); } }; };
