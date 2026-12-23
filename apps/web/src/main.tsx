import { StrictMode, Suspense, lazy, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Link, NavLink, Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import type { Me } from '@mostiic/shared';
import { ApiError, post } from './lib/api';
import { client, useCan, useLive, useMe } from './lib/live';
import { Menu, MenuButton, MenuItem, MenuItems } from '@headlessui/react';
import { ROLE } from '@mostiic/shared';
import { Empty, Icon, type IconName } from './ui/kit';
import { useLogout } from './ui/logout';
import { Toast } from './ui/toast';
import './style.css';
import { en, setLang } from './lib/lang';
import { startTranslating } from './lib/translate';
import { LangSwitch } from './ui/lang';

// كل صفحة ملف لوحده عشان أول فتحة تبقى خفيفة، وبعدها الباقي بينزل في الخلفية
const load = { Home: () => import('./pages/Home'), Events: () => import('./pages/Events'), Event: () => import('./pages/Event'), Warehouse: () => import('./pages/Warehouse'), StockItem: () => import('./pages/StockItem'), Parties: () => import('./pages/Parties'), Money: () => import('./pages/Money'), Users: () => import('./pages/Users'), Purchases: () => import('./pages/Purchases'), Hr: () => import('./pages/Hr') };
const Home = lazy(load.Home), Events = lazy(load.Events), EventPage = lazy(load.Event), Warehouse = lazy(load.Warehouse), StockItem = lazy(load.StockItem), Parties = lazy(load.Parties), Money = lazy(load.Money), Users = lazy(load.Users), Purchases = lazy(load.Purchases), Hr = lazy(load.Hr);
const Request = lazy(() => import('./pages/Purchases').then((m) => ({ default: m.RequestPage }))), Employee = lazy(() => import('./pages/Hr').then((m) => ({ default: m.EmployeePage })));
const Screen = lazy(() => import('./pages/Screen')), Report = lazy(() => import('./pages/Report')), Portal = lazy(() => import('./pages/Portal')), Paper = lazy(() => import('./pages/Paper'));
const Reports = lazy(() => import('./pages/Office').then((m) => ({ default: m.Reports }))), Calendar = lazy(() => import('./pages/Office').then((m) => ({ default: m.Calendar }))), Audit = lazy(() => import('./pages/Office').then((m) => ({ default: m.Audit })));
const busy = <div className="p-10 text-center text-white">بيحمّل…</div>;

function Login() {
  const qc = useQueryClient(), [err, setErr] = useState(''), [wait, setWait] = useState(false);
  return <main className="relative z-0 grid min-h-dvh place-items-center p-5"><LangSwitch cls="absolute top-5 end-5 text-white hover:bg-white/10" /><form onSubmit={async (e) => {
    e.preventDefault(); const d = new FormData(e.currentTarget); setWait(true); setErr('');
    try { const me = await post<Me>('/auth/login', { username: d.get('username'), password: d.get('password') }); qc.removeQueries({ predicate: (q) => q.queryKey[0] !== 'me' }); qc.setQueryData(['me'], me); } catch (x) { setErr((x as Error).message); setWait(false); }
  }} className="w-full max-w-96"><div className="logo mb-8 text-center text-5xl text-white" dir="ltr">MOSTIIC</div>
    <div className="relative grid gap-5 rounded-3xl bg-white px-6 py-8 before:absolute before:inset-x-3 before:-top-3 before:-z-10 before:h-full before:rounded-3xl before:bg-white/40">
      {([['username', 'اسم المستخدم', 'user', 'text', 'username'], ['password', 'الرقم السري', 'lock', 'password', 'current-password']] as const).map(([n, l, i, t, ac]) => <label key={n} className="text-sm">{l}<span className="relative mt-1.5 block"><span className="pointer-events-none absolute inset-y-0 start-0 flex items-center ps-4 text-primary"><Icon name={i} cls="size-6" /></span><input className="field min-h-13 ps-12 text-base" name={n} type={t} autoComplete={ac} autoCapitalize="none" required /></span></label>)}
      {err && <p className="text-sm text-danger" role="alert">{err}</p>}<button className="btn btn-primary min-h-13 text-base" disabled={wait}><Icon name="login" />{wait ? 'لحظة…' : 'ادخل'}</button></div></form></main>;
}
type Page = { to: string; icon: IconName; name: string; short?: string; ok?: boolean };
function Layout({ me }: { me: Me }) {
  const can = useCan(), out = useLogout(), { pathname } = useLocation(), [open, setOpen] = useState(() => { try { return localStorage.getItem('side') !== '0'; } catch { return true; } });
  useEffect(() => { const t = setTimeout(() => { for (const f of Object.values(load)) void f().catch(() => {}); }, 1200); return () => clearTimeout(t); }, []);
  const flip = () => { setOpen(!open); try { localStorage.setItem('side', open ? '0' : '1'); } catch { /* مش مهم */ } };
  const groups: [string, Page[]][] = [['الشغل', [{ to: '/', icon: 'home', name: 'الرئيسية' }, { to: '/events', icon: 'events', name: 'الإيفنتات' }, { to: '/calendar', icon: 'calendar', name: 'التقويم' }, { to: '/templates', icon: 'template', name: 'القوالب', ok: can('manage') }]], ['التشغيل', [{ to: '/stock', icon: 'stock', name: 'المخزن' }, { to: '/scan', icon: 'scan', name: 'سكان', ok: can('store') }, { to: '/purchases', icon: 'buy', name: 'المشتريات' }, { to: '/parties', icon: 'parties', name: 'الورش والموردين', short: 'الورش' }]], ['الإدارة', [{ to: '/hr', icon: 'hr', name: 'شؤون العاملين', short: 'العاملين', ok: can('hr') || can('payroll') }, { to: '/money', icon: 'money', name: 'الفلوس', ok: can('money') }, { to: '/reports', icon: 'chart', name: 'تقرير الشهر', short: 'التقرير', ok: can('money') }, { to: '/users', icon: 'users', name: 'اليوزرات', ok: can('manage') }, { to: '/audit', icon: 'audit', name: 'سجل التعديلات', short: 'السجل', ok: can('audit') }]]];
  const pages = groups.flatMap(([, l]) => l).filter((p) => p.ok !== false), here = pages.find((p) => p.to !== '/' && pathname.startsWith(p.to)) ?? pages[0]!, deep = pathname.split('/').length > 2;
  // مسؤول المخزن السكان عنده في أول الشريط تحت
  const pri = can('store') ? ['/', '/scan', '/stock', '/events'] : [], dock = [...pri.map((t) => pages.find((p) => p.to === t)).filter((p): p is Page => !!p), ...pages.filter((p) => !pri.includes(p.to))];
  return <div className="flex items-start">
    <aside className={`side ${open ? 'w-66' : 'mini w-24'}`}><div className={`flex items-center ${open ? 'justify-between' : 'justify-center'}`}>{open && <Link className="flex items-center gap-2.5 rounded-none! p-0! text-white hover:bg-transparent!" to="/" dir="ltr"><span className="grid size-9 place-items-center rounded-xl bg-white font-logo text-xl font-bold text-primary-dark">M</span><span className="logo text-2xl">MOSTIIC</span></Link>}<button className="grid size-10 place-items-center rounded-full hover:bg-white/10" onClick={flip} aria-label={open ? 'صغّر القايمة' : 'كبّر القايمة'}><Icon name={open ? 'closeSide' : 'openSide'} /></button></div>
      <nav className="grid gap-6">{groups.map(([g, l]) => { const v = l.filter((p) => p.ok !== false); return v.length > 0 && <div key={g} className="grid gap-1.5"><span className={`group-label ${open ? 'px-5' : 'text-center'}`}>{open ? g : '•••'}</span>{v.map((p) => <NavLink key={p.to} to={p.to} end={p.to === '/'} title={open ? undefined : p.name} aria-label={p.name}><Icon name={p.icon} />{open && p.name}</NavLink>)}</div>; })}</nav></aside>
    <div className="w-full px-3 pb-24 md:ps-0 md:pe-5 md:pb-8">
      <header className="flex items-center justify-between gap-4 py-3 text-sm text-white"><Link className="logo md:hidden" to="/" dir="ltr">MOSTIIC</Link><nav className="hidden items-center gap-2 md:flex" aria-label="مكانك"><Link className="text-white/85 hover:text-white" to="/">الرئيسية</Link>{here.to !== '/' && <><Icon name="next" cls="size-4 opacity-70" />{deep ? <Link className="text-white/85 hover:text-white" to={here.to}>{here.name}</Link> : <span>{here.name}</span>}</>}</nav>
        <Menu><MenuButton className="flex items-center gap-3 rounded-xl px-3 py-1.5 hover:bg-white/10"><Icon name="user" cls="size-6" /><span className="text-start leading-tight"><span className="font-semibold">{me.name}</span><br /><span className="text-xs text-white/85">{ROLE[me.role]}</span></span><Icon name="down" cls="size-4" /></MenuButton>
          <MenuItems anchor="bottom end" className="z-50 w-48 rounded-xl border bg-white p-2 text-sm text-slate-600 shadow-lg"><MenuItem><button data-no-tr className="flex w-full items-center gap-3 rounded-full px-4 py-2 data-focus:bg-primary data-focus:text-white" onClick={() => setLang(en ? 'ar' : 'en')}><Icon name="globe" />{en ? 'العربية' : 'English'}</button></MenuItem><MenuItem><button className="flex w-full items-center gap-3 rounded-full px-4 py-2 text-danger data-focus:bg-danger data-focus:text-white" onClick={() => void out()}><Icon name="logout" />خروج</button></MenuItem></MenuItems></Menu></header>
      <main className="min-h-[calc(100dvh-6rem)] rounded-[1.75rem] bg-slate-50 p-4 ring-1 ring-white/40 sm:p-6 xl:p-9" style={{ boxShadow: '0 30px 60px -30px rgb(0 0 0 / .45)' }}>{me.role !== 'workshop' && <Suspense fallback={null}><ClockPrompt /></Suspense>}<Suspense fallback={<p className="mut">بيحمّل…</p>}><Outlet /></Suspense></main></div>
    <nav className="dock" aria-label="القايمة">{dock.slice(0, 4).map((p) => <NavLink key={p.to} to={p.to} end={p.to === '/'}><Icon name={p.icon} cls="size-6" />{p.short ?? p.name}</NavLink>)}{dock.length > 4 && <Menu><MenuButton className="flex flex-1 flex-col items-center gap-0.5 rounded-xl py-1.5 text-xs text-slate-500"><Icon name="home" cls="size-6" />المزيد</MenuButton><MenuItems anchor="top end" className="z-50 w-56 rounded-2xl border bg-white p-2 text-sm shadow-xl">{dock.slice(4).map((p) => <MenuItem key={p.to}><Link to={p.to} className="flex items-center gap-3 rounded-xl px-4 py-2.5 text-slate-700 no-underline data-focus:bg-primary data-focus:text-white"><Icon name={p.icon} />{p.name}</Link></MenuItem>)}</MenuItems></Menu>}</nav>
  </div>;
}
function App() {
  const q = useMe(), me = q.data; useLive(!!me); const can = useCan();
  if (q.error instanceof ApiError && q.error.status === 401) return <Login />;
  if (!me) return q.error ? <div className="p-6"><Empty text={q.error.message}><button className="btn" onClick={() => void q.refetch()}>جرّب تاني</button></Empty></div> : busy;
  if (me.role === 'workshop') return <Suspense fallback={busy}><Portal me={me} /></Suspense>;
  return <Suspense fallback={busy}><Routes>
    <Route path="/screen/:id" element={<Screen />} /><Route path="/events/:id/report" element={<Report />} />{can('sell') && <Route path="/events/:id/paper/:kind" element={<Paper />} />}
    <Route element={<Layout me={me} />}><Route index element={<Home />} /><Route path="events" element={<Events />} /><Route path="events/:id/:tab?" element={<EventPage />} /><Route path="stock" element={<Warehouse />} /><Route path="stock/:id" element={<StockItem />} /><Route path="parties" element={<Parties />} /><Route path="purchases" element={<Purchases />} /><Route path="purchases/:id" element={<Request />} />{(can('hr') || can('payroll')) && <><Route path="hr/:tab?" element={<Hr />} /><Route path="hr/employees/:id" element={<Employee />} /></>}
      {can('money') && <><Route path="money" element={<Money />} /><Route path="reports" element={<Reports />} /></>}<Route path="calendar" element={<Calendar />} /><Route path="templates" element={<Templates />} /><Route path="stock/labels" element={<Labels />} /><Route path="scan" element={<ScanCam />} /><Route path="s/:id" element={<ScanItem />} />{can('audit') && <Route path="audit" element={<Audit />} />}{can('manage') && <Route path="users" element={<Users />} />}<Route path="*" element={<Navigate to="/" replace />} /></Route>
  </Routes></Suspense>;
}
const Templates = lazy(() => import('./pages/Templates')), Labels = lazy(() => import('./pages/Scan').then((m) => ({ default: m.Labels }))), ScanCam = lazy(() => import('./pages/Scan').then((m) => ({ default: m.ScanCam }))), ScanItem = lazy(() => import('./pages/Scan').then((m) => ({ default: m.ScanItem })));
const ClockPrompt = lazy(() => import('./pages/Hr').then((m) => ({ default: m.ClockPrompt })));
const ClientPage = lazy(() => import('./pages/Client')), Memory = lazy(() => import('./pages/Client').then((m) => ({ default: m.Memory })));
/** صفحات العميل والذكرى مفتوحة من غير دخول */
function Root() {
  const { pathname } = useLocation();
  if (/^\/(c|m)\//.test(pathname)) return <Suspense fallback={busy}><Routes><Route path="/c/:t" element={<ClientPage />} /><Route path="/m/:t" element={<Memory />} /></Routes></Suspense>;
  return <App />;
}
const render = () => createRoot(document.getElementById('root')!).render(<StrictMode><QueryClientProvider client={client}><BrowserRouter><Root /></BrowserRouter><Toast /></QueryClientProvider></StrictMode>);
// بالإنجليزي: القاموس بيتحمّل الأول، وبعدين الصفحة تترسم عشان مايبانش عربي ثانية
if (en) void import('./i18n/en.json').then((m) => { startTranslating(m.default as Record<string, string>); render(); }); else render();
