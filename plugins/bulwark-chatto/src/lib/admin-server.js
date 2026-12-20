// The server's own pages (SPEC 8, M5): its profile and security, neighbours, connected
// apps, invite codes, the event log, jobs and the system's state. Chatto decides who may.
import { createChattoClient } from '@chatto/client/api/connect';
import { updateMask } from '@chatto/client/api/updateMask';
// The library publishes no path to its generated services.
import { AdminDiagnosticsService } from '../../node_modules/@chatto/client/api-types/src/chatto/admin/v1/diagnostics_connect.js';
import { AdminEventLogService } from '../../node_modules/@chatto/client/api-types/src/chatto/admin/v1/event_log_connect.js';
import { AdminInvitationCodeService } from '../../node_modules/@chatto/client/api-types/src/chatto/admin/v1/invitations_connect.js';
import { AdminJobService } from '../../node_modules/@chatto/client/api-types/src/chatto/admin/v1/jobs_connect.js';
import { AdminOAuthClientService } from '../../node_modules/@chatto/client/api-types/src/chatto/admin/v1/oauth_clients_connect.js';
import { AdminServerService } from '../../node_modules/@chatto/client/api-types/src/chatto/admin/v1/server_connect.js';
import { tr } from './i18n.js';

const time = (stamp) => stamp?.toDate?.().toISOString() ?? null;
// Chatto's counts are 64 bits; these stay far below where a number stops being exact.
const number = (value) => Number(value ?? 0);

// ---- Chatto's choices (its numbers) ----
export const ADMISSION = [{ value: '1', label: tr('Anyone may sign up') }, { value: '2', label: tr('An invite code is needed') }];
export const APP_POLICIES = [{ value: '1', label: tr('Ask each person') }, { value: '2', label: tr('Trusted') }, { value: '3', label: tr('Blocked') }];
const CODE_STATUS = { 1: 'active', 2: 'expired', 3: 'used', 4: 'revoked' };
const JOB_STATUS = { 1: 'queued', 2: 'running', 3: 'succeeded', 4: 'failed' };
export const JOB_FILTERS = [{ value: '0', label: tr('All jobs') }, { value: '4', label: tr('Failed') }, { value: '1', label: tr('Queued') }];
const WORKER = { 1: 'inactive', 2: 'healthy', 3: 'working', 4: 'unconfirmed', 5: 'stalled', 6: 'unavailable' };
const CLEANUP = { 1: 'inactive', 2: 'starting', 3: 'healthy', 4: 'retrying', 5: 'stalled', 6: 'unavailable' };
const CALLS = { 1: tr('not set up'), 2: 'connected', 3: 'unreachable', 4: 'refused', 5: 'failing' };

const toConfig = (res) => ({
  name: res.config?.serverName ?? '', description: res.config?.description ?? '', motd: res.config?.motd ?? '', welcome: res.config?.welcomeMessage ?? '',
  admission: String(res.config?.registration?.admission || 1),
  shownName: res.publicProfile?.name ?? '', logo: res.publicProfile?.logoUrl || null, banner: res.publicProfile?.bannerUrl || null,
});
const toCode = (c) => ({ id: c.id, code: c.code, by: c.createdBy, note: c.note, status: CODE_STATUS[c.status] ?? 'expired', createdAt: time(c.createdAt), expiresAt: time(c.expiresAt) });
const toEvent = (e) => ({ sequence: String(e.sequence), type: e.eventType, actor: e.actorId, subject: e.subject, about: [e.aggregateType, e.aggregateId].filter(Boolean).join(' '), at: time(e.createdAt), payload: e.payloadJson });
const toJob = (j) => ({
  id: j.id, type: j.type, status: JOB_STATUS[j.status] ?? 'queued', attempts: j.attempts, most: j.maxAttempts, createdAt: time(j.createdAt), updatedAt: time(j.updatedAt),
  nextAt: time(j.nextAttemptAt), failure: j.failure, version: j.version, mayRetry: j.retry === 1,
});

export function createServerAdminAPI(config) {
  const server = createChattoClient(AdminServerService, config);
  const codes = createChattoClient(AdminInvitationCodeService, config);
  const events = createChattoClient(AdminEventLogService, config);
  const jobs = createChattoClient(AdminJobService, config);
  const apps = createChattoClient(AdminOAuthClientService, config);
  const diagnostics = createChattoClient(AdminDiagnosticsService, config);
  const image = async (file) => ({ image: { image: new Uint8Array(await file.arrayBuffer()), filename: file.name, contentType: file.type } });
  return {
    config: async () => toConfig(await server.getServerConfig({})),
    /** Of { name, description, motd, welcome, admission }, those given. */
    async updateConfig({ name, description, motd, welcome, admission }) {
      const values = { serverName: name, description, motd, welcomeMessage: welcome };
      const mask = updateMask(values, Object.keys(values));
      const registration = admission === undefined ? undefined : { admission: Number(admission) };
      if (registration) mask.paths.push('registration.admission');
      return toConfig(await server.updateServerConfig({ ...values, registration, updateMask: mask }));
    },
    uploadLogo: async (file) => server.uploadServerLogo(await image(file)),
    deleteLogo: () => server.deleteServerLogo({}),
    uploadBanner: async (file) => server.uploadServerBanner(await image(file)),
    deleteBanner: () => server.deleteServerBanner({}),
    blocked: async () => [...(await server.getServerSecurityConfig({})).blockedUsernames],
    setBlocked: async (names) => [...(await server.updateBlockedUsernames({ blockedUsernames: names, updateMask: { paths: ['blocked_usernames'] } })).blockedUsernames],
    neighbours: async () => (await server.listNeighbors({})).neighbors.map((n) => ({ id: n.id, origin: n.origin, revision: n.revision })),
    addNeighbour: (origin) => server.createNeighbor({ origin }),
    removeNeighbour: ({ id, revision }) => server.deleteNeighbor({ neighborId: id, revision }),

    apps: async () => (await apps.listOAuthClients({ page: { limit: 100, offset: 0 } })).oauthClients
      .map((a) => ({ id: a.clientId, name: a.clientName || a.clientId, origin: a.clientOrigin, policy: String(a.policy || 1), users: a.authorizedUserCount, lastAt: time(a.lastAuthorizationAt) })),
    setAppPolicy: (clientId, policy) => apps.updateOAuthClientPolicy({ clientId, policy: Number(policy), updateMask: { paths: ['policy'] } }),

    async codes() {
      const res = await codes.listInvitationCodes({ page: { limit: 100, offset: 0 } });
      return { codes: res.invitationCodes.map(toCode), total: number(res.page?.totalCount) };
    },
    createCode: async (note) => toCode((await codes.createInvitationCode({ note })).invitationCode),
    revokeCode: (id) => codes.revokeInvitationCode({ id }),

    eventTypes: async () => [...(await events.listEventTypes({})).eventTypes].sort(),
    /** Newest first, older than `before`: { entries, older, cursor, limited }. */
    async events({ type, actor, before } = {}) {
      const res = await events.listEvents({ limit: 50, before: before || undefined, filter: { eventType: type || '', actorId: actor || '' } });
      return { entries: res.entries.map(toEvent), older: res.hasOlder, cursor: res.endCursor ?? '', limited: res.scanLimited };
    },
    async event(sequence) {
      const res = await events.getEvent({ sequence });
      return res.entry ? toEvent(res.entry) : null;
    },

    async jobs(status, cursor = '') {
      const res = await jobs.listJobs({ pageSize: 50, cursor, status: Number(status) || 0 });
      return { jobs: res.jobs.map(toJob), cursor: res.nextCursor };
    },
    async job(id) {
      const res = await jobs.getJob({ id });
      return res.job ? toJob(res.job) : null;
    },
    retryJob: ({ id, version }) => jobs.retryJob({ id, version }),
    deleteJob: ({ id, version }) => jobs.deleteJob({ id, version }),

    system: async () => toSystem(await diagnostics.getSystemInfo({})),
  };
}

function toSystem(res) {
  const info = res.systemInfo ?? {};
  const account = info.account ?? {};
  const nats = info.nats ?? {};
  return {
    version: info.connection?.version ?? '', connected: !!info.connection?.connected, delay: info.connection?.rtt ?? '',
    users: info.stats?.userCount ?? 0, rooms: info.stats?.channelRoomCount ?? 0, directs: info.stats?.dmRoomCount ?? 0,
    events: number(nats.totalMessages), bytes: number(nats.totalBytes), waiting: number(nats.totalConsumerPending),
    limits: [
      { label: tr('Storage'), used: number(account.storageUsed), most: number(account.storage), bytes: true },
      { label: tr('Memory'), used: number(account.memoryUsed), most: number(account.memory), bytes: true },
      { label: tr('Streams'), used: number(account.streamsUsed), most: number(account.streams) },
      { label: tr('Consumers'), used: number(account.consumersUsed), most: number(account.consumers) },
    ],
    streams: (nats.streams ?? []).map((s) => ({ name: s.name, messages: number(s.messages), bytes: number(s.bytes), storage: s.storage })),
    projections: res.projectionsAvailable === false ? null
      : (res.projections ?? []).map((p) => ({ key: p.key, name: p.name || p.key, entries: number(p.entryCount), bytes: number(p.estimatedBytes), lag: number(p.lag), failed: !!p.failed, stalled: !!p.stalled, failure: p.failure })),
    workers: (res.durableWorkers ?? []).map((w) => ({ key: w.key, health: WORKER[w.health] ?? 'unconfirmed', pending: number(w.pendingCount) })),
    cleanup: res.assetCleanup ? { health: CLEANUP[res.assetCleanup.health] ?? 'unavailable', pending: number(res.assetCleanup.pendingCount) } : null,
    calls: res.livekit?.enabled ? { state: CALLS[res.livekit.connectionState] ?? 'failing', error: res.livekit.connectionError, url: res.livekit.url } : null,
  };
}

// ---- reading them ----
export function size(bytes) {
  const units = ['B', 'kB', 'MB', 'GB', 'TB'];
  let value = Math.max(0, bytes);
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) { value /= 1024; unit += 1; }
  return `${unit && value < 10 ? value.toFixed(1) : Math.round(value)} ${units[unit]}`;
}

const BAD_WORKER = ['stalled', 'unavailable'];

/** One line per check, worst news first: [{ id, label, ok, text }]. */
export function health(system) {
  const failed = system.projections?.filter((p) => p.failed || p.stalled) ?? [];
  const stuck = system.workers.filter((w) => BAD_WORKER.includes(w.health));
  // A limit of nothing or less is no limit.
  const full = system.limits.filter((l) => l.most > 0 && l.used / l.most >= 0.9);
  const checks = [
    { id: 'connection', label: tr('Message store'), ok: system.connected, text: system.connected ? tr('Connected') : tr('Not connected') },
    system.projections ? { id: 'projections', label: tr('Views of the data'), ok: !failed.length, text: failed.length ? tr('Behind or broken: {0}', failed.map((p) => words(p.name)).join(', ')) : tr('Up to date') } : null,
    { id: 'workers', label: tr('Background work'), ok: !stuck.length, text: stuck.length ? tr('Stuck: {0}', stuck.map((w) => words(w.key)).join(', ')) : tr('Running') },
    system.cleanup ? { id: 'cleanup', label: tr('Removing deleted files'), ok: !BAD_WORKER.includes(system.cleanup.health), text: tr('{0} waiting', system.cleanup.pending) } : null,
    { id: 'limits', label: tr('Limits'), ok: !full.length, text: full.length ? tr('Nearly full: {0}', full.map((l) => l.label.toLowerCase()).join(', ')) : tr('Room to spare') },
    system.calls ? { id: 'calls', label: tr('Call server'), ok: system.calls.state === 'connected', text: [system.calls.state[0].toUpperCase() + system.calls.state.slice(1), system.calls.error].filter(Boolean).join(': ') } : null,
  ].filter(Boolean);
  return checks.sort((a, b) => Number(a.ok) - Number(b.ok));
}

/** Names on lines or between commas, once each, without spaces. */
export const blockedList = (text) => [...new Set(String(text).split(/[\n,]/).map((n) => n.trim()).filter(Boolean))];

export const MAX_BLOCKED = 1000;
export const MAX_CODE_NOTE = 250;                          // code points

export function configProblem({ name, description, motd, welcome }) {
  // Every text may be empty: Chatto then shows its own default.
  const long = [['name', name, 80], ['description', description, 500], [tr('message of the day'), motd, 1000], [tr('welcome message'), welcome, 10000]].find(([, text, most]) => [...text.trim()].length > most);
  return long ? tr('The {0} is at most {1} characters.', long[0], long[2]) : null;
}

/** A neighbour's address as typed: a host, or a web address. */
export function neighbourOrigin(typed) {
  const text = String(typed).trim();
  if (!text) return null;
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`);
    return ['http:', 'https:'].includes(url.protocol) && url.hostname.includes('.') ? url.origin : null;
  } catch { return null; }
}

/** An event's type or a job's, as words: "UserRoleAssignedEvent" -> "User role assigned". */
export function words(type) {
  const text = String(type).split('.').pop().replace(/Event$/, '').replace(/[_-]+/g, ' ').replace(/([a-z0-9])([A-Z])/g, '$1 $2').trim().toLowerCase();
  return text ? text[0].toUpperCase() + text.slice(1) : String(type);
}

/** An event's content, indented; as it came if it isn't JSON. */
export function pretty(payload) {
  try { return JSON.stringify(JSON.parse(payload), null, 2); } catch { return payload ?? ''; }
}
