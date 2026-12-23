import { en, setLang } from '../lib/lang';
import { Icon } from './icon';

/** زرار عربي / English، بيتحفظ في المتصفح */
export const LangSwitch = ({ cls = '' }: { cls?: string }) => <button type="button" data-no-tr className={`inline-flex items-center gap-2 rounded-full border border-white/30 px-3 py-1.5 text-sm ${cls}`} onClick={() => setLang(en ? 'ar' : 'en')} aria-label={en ? 'التحويل للعربي' : 'Switch to English'}><Icon name="globe" cls="size-4.5" />{en ? 'العربية' : 'English'}</button>;
