import { sqliteTable, integer, real, text, customType, index, uniqueIndex, type AnySQLiteColumn } from 'drizzle-orm/sqlite-core';
import { ROLE, STAGE, SECTION, TASK_STATUS, VERSION_STATUS, JOB_STATUS, SUPPLY_STATUS, PARTY_TYPE, MOVE_TYPE, OWNER, EXPENSE_CAT, PAY_METHOD, FILE_KIND, ENTITY, PR_STATUS, PO_STATUS, CONTRACT, LEAVE_TYPE, LEAVE_STATUS, SALARY_KIND } from '@mostiic/shared';

const en = <T extends Record<string, string>>(name: string, o: T) => text(name, { enum: Object.keys(o) as [keyof T & string, ...(keyof T & string)[]] });
const pk = () => integer('id').primaryKey({ autoIncrement: true });
const boolean = (n: string) => integer(n, { mode: 'boolean' });
const at = (n: string) => integer(n, { mode: 'timestamp_ms' });
const created = () => at('created_at').notNull().$defaultFn(() => new Date());
/** الفلوس بتتخزن بالقرش (رقم صحيح) عشان الجمع يطلع مظبوط، والكود بيشوفها بالجنيه */
const money = customType<{ data: number; driverData: number }>({ dataType: () => 'integer', toDriver: (v) => Math.round(v * 100), fromDriver: (v) => v / 100 });

export const parties = sqliteTable('parties', {
  id: pk(), name: text('name').notNull(), type: en('type', PARTY_TYPE).notNull(), specialty: text('specialty'),
  phone: text('phone'), email: text('email'), notes: text('notes'), createdAt: created(),
});

export const users = sqliteTable('users', {
  id: pk(), name: text('name').notNull(), username: text('username').notNull(), email: text('email'),
  role: en('role', ROLE).notNull(), partyId: integer('party_id').references(() => parties.id), passwordHash: text('password_hash').notNull(),
  tokenVersion: integer('token_version').notNull().default(0), active: boolean('active').notNull().default(true), createdAt: created(),
}, (t) => [uniqueIndex('users_username').on(t.username), index('users_party').on(t.partyId)]);

export const events = sqliteTable('events', {
  id: pk(), title: text('title').notNull(), clientName: text('client_name').notNull(), clientPhone: text('client_phone'),
  venue: text('venue'), venueNotes: text('venue_notes'), venueContact: text('venue_contact'),
  startsAt: at('starts_at').notNull(), endsAt: at('ends_at').notNull(), stage: en('stage', STAGE).notNull().default('request'), managerId: integer('manager_id').references(() => users.id),
  notes: text('notes'), budget: money('budget').notNull().default(0), contractValue: money('contract_value').notNull().default(0),
  archived: boolean('archived').notNull().default(false), createdAt: created(),
  proposalNote: text('proposal_note'), clientToken: text('client_token'), shareToken: text('share_token'), acceptedAt: at('accepted_at'), acceptedBy: text('accepted_by'),
}, (t) => [index('events_list').on(t.archived, t.startsAt), uniqueIndex('events_client_token').on(t.clientToken), uniqueIndex('events_share_token').on(t.shareToken)]);

const ev = () => integer('event_id').notNull().references(() => events.id, { onDelete: 'cascade' });

export const timeline = sqliteTable('timeline', { id: pk(), eventId: ev(), at: at('at').notNull(), title: text('title').notNull() }, (t) => [index('timeline_event').on(t.eventId, t.at)]);

export const tasks = sqliteTable('tasks', {
  id: pk(), eventId: ev(), title: text('title').notNull(), section: en('section', SECTION).notNull(), assigneeId: integer('assignee_id').references(() => users.id),
  dueAt: at('due_at'), dependsOnId: integer('depends_on_id').references((): AnySQLiteColumn => tasks.id, { onDelete: 'set null' }), notes: text('notes'),
  requestId: integer('request_id').references((): AnySQLiteColumn => purchaseRequests.id, { onDelete: 'set null' }),
  status: en('status', TASK_STATUS).notNull().default('todo'), problem: text('problem'),
  needsPhoto: boolean('needs_photo').notNull().default(false), needsReview: boolean('needs_review').notNull().default(false),
  doneById: integer('done_by_id').references(() => users.id), doneAt: at('done_at'), createdAt: created(),
}, (t) => [index('tasks_event').on(t.eventId, t.status, t.dueAt), index('tasks_mine').on(t.assigneeId, t.status, t.dueAt)]);

export const comments = sqliteTable('comments', { id: pk(), taskId: integer('task_id').notNull().references(() => tasks.id, { onDelete: 'cascade' }), userId: integer('user_id').notNull().references(() => users.id), body: text('body').notNull(), createdAt: created() }, (t) => [index('comments_task').on(t.taskId)]);

export const files = sqliteTable('files', {
  id: pk(), eventId: integer('event_id').references(() => events.id), entity: text('entity', { enum: ENTITY }).notNull(), entityId: integer('entity_id').notNull(), kind: en('kind', FILE_KIND).notNull(),
  key: text('key').notNull(), name: text('name').notNull(), mime: text('mime').notNull(), size: integer('size').notNull(),
  ready: boolean('ready').notNull().default(false), userId: integer('user_id').notNull().references(() => users.id), createdAt: created(),
}, (t) => [index('files_entity').on(t.entity, t.entityId), index('files_event').on(t.eventId, t.kind)]);

export const designs = sqliteTable('designs', { id: pk(), eventId: ev(), title: text('title').notNull(), notes: text('notes'), createdAt: created() }, (t) => [index('designs_event').on(t.eventId)]);
export const versions = sqliteTable('design_versions', {
  id: pk(), designId: integer('design_id').notNull().references(() => designs.id, { onDelete: 'cascade' }), no: integer('no').notNull(), fileId: integer('file_id').notNull().references(() => files.id), notes: text('notes'),
  status: en('status', VERSION_STATUS).notNull().default('pending'), clientName: text('client_name'), decisionNote: text('decision_note'), decidedAt: at('decided_at'), createdAt: created(),
}, (t) => [uniqueIndex('versions_no').on(t.designId, t.no)]);

export const jobs = sqliteTable('jobs', {
  id: pk(), eventId: ev(), designId: integer('design_id').notNull().references(() => designs.id), versionId: integer('version_id').notNull().references(() => versions.id), partyId: integer('party_id').notNull().references(() => parties.id),
  title: text('title').notNull(), dims: text('dims'), qty: integer('qty').notNull(), dueAt: at('due_at').notNull(), notes: text('notes'), price: money('price').notNull().default(0),
  status: en('status', JOB_STATUS).notNull().default('sent'), reviewNote: text('review_note'), sentAt: at('sent_at').notNull(), seenAt: at('seen_at'), submittedAt: at('submitted_at'), approvedAt: at('approved_at'), deliveredAt: at('delivered_at'), remindedAt: at('reminded_at'), createdAt: created(),
}, (t) => [index('jobs_event').on(t.eventId, t.status), index('jobs_party').on(t.partyId, t.status), index('jobs_due').on(t.status, t.dueAt)]);
export const messages = sqliteTable('job_messages', { id: pk(), jobId: integer('job_id').notNull().references(() => jobs.id, { onDelete: 'cascade' }), userId: integer('user_id').notNull().references(() => users.id), body: text('body'), fileId: integer('file_id').references(() => files.id), createdAt: created() }, (t) => [index('messages_job').on(t.jobId)]);

export const supplies = sqliteTable('supplies', {
  id: pk(), eventId: ev(), partyId: integer('party_id').notNull().references(() => parties.id), title: text('title').notNull(), qty: integer('qty').notNull().default(1), dueAt: at('due_at'),
  status: en('status', SUPPLY_STATUS).notNull().default('agreed'), notes: text('notes'), price: money('price').notNull().default(0), createdAt: created(),
}, (t) => [index('supplies_event').on(t.eventId), index('supplies_party').on(t.partyId)]);

export const ratings = sqliteTable('ratings', { id: pk(), partyId: integer('party_id').notNull().references(() => parties.id), eventId: ev(), punctuality: integer('punctuality').notNull(), quality: integer('quality').notNull(), note: text('note'), createdAt: created() }, (t) => [uniqueIndex('ratings_once').on(t.partyId, t.eventId)]);

export const stock = sqliteTable('stock_items', {
  id: pk(), name: text('name').notNull(), category: en('category', SECTION).notNull(), originEventId: integer('origin_event_id').references(() => events.id), location: text('location'), serial: text('serial'),
  owner: en('owner', OWNER).notNull().default('own'), notes: text('notes'), total: integer('qty_total').notNull(), inside: integer('qty_inside').notNull(), broken: integer('qty_broken').notNull().default(0), createdAt: created(),
}, (t) => [index('stock_name').on(t.name), index('stock_origin').on(t.originEventId)]);
export const reservations = sqliteTable('reservations', {
  id: pk(), itemId: integer('item_id').notNull().references(() => stock.id), eventId: ev(), qty: integer('qty').notNull(), out: integer('qty_out').notNull().default(0), back: integer('qty_back').notNull().default(0), lost: integer('qty_lost').notNull().default(0),
  fromAt: at('from_at').notNull(), toAt: at('to_at').notNull(), createdAt: created(),
}, (t) => [uniqueIndex('reservations_once').on(t.itemId, t.eventId), index('reservations_dates').on(t.itemId, t.fromAt, t.toAt), index('reservations_event').on(t.eventId)]);
export const movements = sqliteTable('movements', {
  id: pk(), itemId: integer('item_id').notNull().references(() => stock.id), eventId: integer('event_id').references(() => events.id), type: en('type', MOVE_TYPE).notNull(), qty: integer('qty').notNull(), damaged: integer('damaged').notNull().default(0),
  recipient: text('recipient'), note: text('note'), userId: integer('user_id').notNull().references(() => users.id), createdAt: created(),
}, (t) => [index('movements_item').on(t.itemId, t.id)]);

export const extras = sqliteTable('client_extras', { id: pk(), eventId: ev(), title: text('title').notNull(), amount: money('amount').notNull(), approvedBy: text('approved_by').notNull(), approvedAt: at('approved_at').notNull(), createdAt: created() }, (t) => [index('extras_event').on(t.eventId)]);
export const payments = sqliteTable('payments', {
  id: pk(), eventId: ev(), direction: text('direction', { enum: ['in', 'out'] }).notNull(), partyId: integer('party_id').references(() => parties.id), amount: money('amount').notNull(), method: en('method', PAY_METHOD).notNull(), paidAt: at('paid_at').notNull(), note: text('note'), userId: integer('user_id').notNull().references(() => users.id), createdAt: created(),
}, (t) => [index('payments_event').on(t.eventId, t.direction), index('payments_party').on(t.partyId)]);
export const expenses = sqliteTable('expenses', {
  id: pk(), eventId: ev(), title: text('title').notNull(), category: en('category', EXPENSE_CAT).notNull(), amount: money('amount').notNull(), spentAt: at('spent_at').notNull(), custodyUserId: integer('custody_user_id').references(() => users.id), userId: integer('user_id').notNull().references(() => users.id), createdAt: created(),
}, (t) => [index('expenses_event').on(t.eventId), index('expenses_custody').on(t.custodyUserId)]);
export const advances = sqliteTable('advances', { id: pk(), userId: integer('user_id').notNull().references(() => users.id), kind: text('kind', { enum: ['give', 'back'] }).notNull(), amount: money('amount').notNull(), givenAt: at('given_at').notNull(), note: text('note'), createdById: integer('created_by_id').notNull().references(() => users.id), createdAt: created() }, (t) => [index('advances_user').on(t.userId)]);

export const activities = sqliteTable('activities', { id: pk(), eventId: ev(), userId: integer('user_id').references(() => users.id), text: text('text').notNull(), createdAt: created() }, (t) => [index('activities_event').on(t.eventId, t.id)]);
export const outbox = sqliteTable('outbox', { id: pk(), to: text('to_email').notNull(), subject: text('subject').notNull(), html: text('html').notNull(), status: text('status', { enum: ['wait', 'sent', 'failed'] }).notNull().default('wait'), attempts: integer('attempts').notNull().default(0), nextAt: at('next_at').notNull(), error: text('error'), createdAt: created() }, (t) => [index('outbox_wait').on(t.status, t.nextAt)]);

/* ---------- المشتريات ---------- */
export const purchaseRequests = sqliteTable('purchase_requests', {
  id: pk(), eventId: integer('event_id').references(() => events.id), title: text('title').notNull(), neededBy: at('needed_by'), notes: text('notes'),
  requesterId: integer('requester_id').notNull().references(() => users.id), status: en('status', PR_STATUS).notNull().default('pending'),
  decidedById: integer('decided_by_id').references(() => users.id), decidedAt: at('decided_at'), decisionNote: text('decision_note'), createdAt: created(),
}, (t) => [index('pr_status').on(t.status, t.id), index('pr_requester').on(t.requesterId)]);
export const prLines = sqliteTable('pr_lines', {
  id: pk(), requestId: integer('request_id').notNull().references(() => purchaseRequests.id, { onDelete: 'cascade' }), name: text('name').notNull(), qty: integer('qty').notNull(),
  unit: text('unit'), category: en('category', SECTION), estPrice: money('est_price'),
}, (t) => [index('pr_lines_request').on(t.requestId)]);
export const quotes = sqliteTable('quotes', {
  id: pk(), requestId: integer('request_id').notNull().references(() => purchaseRequests.id, { onDelete: 'cascade' }), partyId: integer('party_id').notNull().references(() => parties.id),
  total: money('total').notNull(), days: integer('days'), notes: text('notes'), chosen: boolean('chosen').notNull().default(false), createdAt: created(),
}, (t) => [index('quotes_request').on(t.requestId)]);
export const purchaseOrders = sqliteTable('purchase_orders', {
  id: pk(), requestId: integer('request_id').notNull().references(() => purchaseRequests.id), quoteId: integer('quote_id').notNull().references(() => quotes.id), partyId: integer('party_id').notNull().references(() => parties.id),
  eventId: integer('event_id').references(() => events.id), total: money('total').notNull(), status: en('status', PO_STATUS).notNull().default('open'), expectedAt: at('expected_at'),
  createdById: integer('created_by_id').notNull().references(() => users.id), createdAt: created(),
}, (t) => [index('po_status').on(t.status), index('po_event').on(t.eventId), index('po_party').on(t.partyId)]);
export const poLines = sqliteTable('po_lines', {
  id: pk(), poId: integer('po_id').notNull().references(() => purchaseOrders.id, { onDelete: 'cascade' }), name: text('name').notNull(), qty: integer('qty').notNull(), unit: text('unit'),
  category: en('category', SECTION), received: integer('received').notNull().default(0), stockItemId: integer('stock_item_id').references(() => stock.id),
}, (t) => [index('po_lines_po').on(t.poId)]);
export const poInvoices = sqliteTable('po_invoices', {
  id: pk(), poId: integer('po_id').notNull().references(() => purchaseOrders.id, { onDelete: 'cascade' }), no: text('no').notNull(), amount: money('amount').notNull(), dueAt: at('due_at'),
  createdById: integer('created_by_id').notNull().references(() => users.id), createdAt: created(),
}, (t) => [index('po_invoices_po').on(t.poId)]);
export const poPayments = sqliteTable('po_payments', {
  id: pk(), invoiceId: integer('invoice_id').notNull().references(() => poInvoices.id, { onDelete: 'cascade' }), amount: money('amount').notNull(), method: en('method', PAY_METHOD).notNull(),
  paidAt: at('paid_at').notNull(), note: text('note'), userId: integer('user_id').notNull().references(() => users.id), createdAt: created(),
}, (t) => [index('po_payments_invoice').on(t.invoiceId)]);

/* ---------- شؤون العاملين ---------- */
export const employees = sqliteTable('employees', {
  id: pk(), userId: integer('user_id').references(() => users.id), name: text('name').notNull(), jobTitle: text('job_title'), department: text('department'), phone: text('phone'), nationalId: text('national_id'),
  hiredAt: at('hired_at'), contract: en('contract', CONTRACT).notNull().default('full'), contractEnd: at('contract_end'), baseSalary: money('base_salary').notNull().default(0), allowances: money('allowances').notNull().default(0),
  annualLeave: integer('annual_leave').notNull().default(21), workStart: text('work_start').notNull().default('09:00'), workEnd: text('work_end').notNull().default('17:00'),
  active: boolean('active').notNull().default(true), notes: text('notes'), createdAt: created(),
}, (t) => [uniqueIndex('employees_user').on(t.userId)]);
const emp = () => integer('employee_id').notNull().references(() => employees.id, { onDelete: 'cascade' });
/** day و month بتوقيت القاهرة: 2026-12-22 و 2026-12 */
export const attendance = sqliteTable('attendance', {
  id: pk(), employeeId: emp(), day: text('day').notNull(), inAt: at('in_at'), outAt: at('out_at'), lateMin: integer('late_min').notNull().default(0), note: text('note'),
  // مكان الموبايل وقت التسجيل، والدقة بالمتر. فاضي لو الموظف ماسمحش بالموقع
  inLat: real('in_lat'), inLng: real('in_lng'), inAcc: integer('in_acc'), outLat: real('out_lat'), outLng: real('out_lng'), outAcc: integer('out_acc'),
}, (t) => [uniqueIndex('attendance_day').on(t.employeeId, t.day), index('attendance_by_day').on(t.day)]);
export const leaves = sqliteTable('leaves', {
  id: pk(), employeeId: emp(), type: en('type', LEAVE_TYPE).notNull(), fromDay: text('from_day').notNull(), toDay: text('to_day').notNull(), days: integer('days').notNull(), hours: integer('hours'),
  reason: text('reason'), status: en('status', LEAVE_STATUS).notNull().default('pending'), decidedById: integer('decided_by_id').references(() => users.id), decidedAt: at('decided_at'), createdAt: created(),
}, (t) => [index('leaves_employee').on(t.employeeId, t.fromDay), index('leaves_status').on(t.status)]);
export const salaryItems = sqliteTable('salary_items', {
  id: pk(), employeeId: emp(), month: text('month').notNull(), kind: en('kind', SALARY_KIND).notNull(), amount: money('amount').notNull(), note: text('note'),
  createdById: integer('created_by_id').notNull().references(() => users.id), createdAt: created(),
}, (t) => [index('salary_items_month').on(t.month, t.employeeId)]);
export const payrollRuns = sqliteTable('payroll_runs', { id: pk(), month: text('month').notNull(), status: text('status', { enum: ['draft', 'closed'] }).notNull().default('draft'), createdAt: created() }, (t) => [uniqueIndex('payroll_month').on(t.month)]);
export const payrollLines = sqliteTable('payroll_lines', {
  id: pk(), runId: integer('run_id').notNull().references(() => payrollRuns.id, { onDelete: 'cascade' }), employeeId: emp(),
  base: money('base').notNull(), allowances: money('allowances').notNull(), bonus: money('bonus').notNull(), deductions: money('deductions').notNull(), advance: money('advance').notNull(),
  lateMin: integer('late_min').notNull(), late: money('late').notNull(), unpaidDays: integer('unpaid_days').notNull(), unpaid: money('unpaid').notNull(), net: money('net').notNull(), paid: boolean('paid').notNull().default(false), paidAt: at('paid_at'),
}, (t) => [uniqueIndex('payroll_line').on(t.runId, t.employeeId)]);

/** بنود عرض السعر والفاتورة اللي بتروح للعميل */
export const clientItems = sqliteTable('client_items', {
  id: pk(), eventId: ev(), title: text('title').notNull(), details: text('details'), qty: integer('qty').notNull().default(1), unitPrice: money('unit_price').notNull(), sort: integer('sort').notNull().default(0),
  optional: boolean('optional').notNull().default(false), chosen: boolean('chosen').notNull().default(false),
}, (t) => [index('client_items_event').on(t.eventId, t.sort)]);

/** سجل كل تعديل: مين عمل إيه وإمتى */
export const auditLog = sqliteTable('audit_log', {
  id: pk(), userId: integer('user_id').references(() => users.id), action: text('action').notNull(), entity: text('entity'), entityId: integer('entity_id'),
  eventId: integer('event_id'), detail: text('detail'), ip: text('ip'), at: created(),
}, (t) => [index('audit_at').on(t.at), index('audit_user').on(t.userId, t.at)]);

/** مخطط المكان: الترابيزات والمسرح والإضاءة، والعميل بيوافق عليه */
export const floorPlans = sqliteTable('floor_plans', {
  id: pk(), eventId: ev(), width: integer('width').notNull(), height: integer('height').notNull(), items: text('items').notNull().default('[]'),
  approvedAt: at('approved_at'), approvedBy: text('approved_by'), updatedAt: at('updated_at').notNull().$defaultFn(() => new Date()),
}, (t) => [uniqueIndex('floor_plans_event').on(t.eventId)]);

/** تقييم العميل بعد الإيفنت */
export const feedback = sqliteTable('feedback', {
  id: pk(), eventId: ev(), name: text('name').notNull(), rating: integer('rating').notNull(), comment: text('comment'), allowPublish: boolean('allow_publish').notNull().default(false), createdAt: created(),
}, (t) => [uniqueIndex('feedback_event').on(t.eventId)]);

/** قوالب الإيفنتات: مهام بمواعيدها وجدول اليوم وبنود العرض وحاجات المخزن */
export const templates = sqliteTable('templates', {
  id: pk(), name: text('name').notNull(), description: text('description'), data: text('data').notNull(), used: integer('used').notNull().default(0), createdAt: created(),
});
