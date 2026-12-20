// Add-on 7: incidents from PagerDuty, Opsgenie and incident.io (or any JSON) become Jira incidents.
// Pure normalisers: each turns a webhook body into one shape, or null for events we ignore
// (acknowledgements, resolutions, notes).
import type { IncidentSource, Severity } from '../../shared/types';
import { normalizeList } from '../lib/text';

export interface ExternalIncident {
  source: IncidentSource;
  externalId: string;
  title: string;
  description: string;
  services: string[];
  symptoms: string[];
  severity: Severity;
  url?: string;
}

type Json = Record<string, any>;

const slug = (s: string) => s.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

function sev(value: unknown): Severity {
  const v = String(value ?? '').toLowerCase();
  const n = v.match(/(?:sev|p)\s*-?\s*([0-5])/)?.[1] ?? v.match(/^([1-5])$/)?.[1];
  if (n !== undefined) return (`SEV${Math.min(4, Math.max(1, Number(n) || 1))}` as Severity);
  if (['critical', 'high', 'major', 'urgent'].includes(v)) return v === 'critical' ? 'SEV1' : 'SEV2';
  if (['low', 'minor', 'info', 'informational'].includes(v)) return 'SEV4';
  return 'SEV3';
}

/** PagerDuty v3 webhooks: only incident.triggered creates an incident. */
export function fromPagerDuty(body: Json): ExternalIncident | null {
  const e = body.event;
  if (!e || e.event_type !== 'incident.triggered') return null;
  const d = e.data ?? {};
  return {
    source: 'pagerduty',
    externalId: String(d.id ?? e.id),
    title: String(d.title ?? 'PagerDuty incident'),
    description: [d.description, d.body?.details].filter(Boolean).join('\n') || String(d.title ?? ''),
    services: d.service?.summary ? [slug(d.service.summary)] : [],
    symptoms: [],
    severity: sev(d.priority?.summary ?? (d.urgency === 'high' ? 'high' : d.urgency)),
    url: d.html_url,
  };
}

/** Opsgenie outgoing webhook: only the Create action creates an incident. */
export function fromOpsgenie(body: Json): ExternalIncident | null {
  if (body.action !== 'Create' || !body.alert) return null;
  const a = body.alert;
  const tags: string[] = Array.isArray(a.tags) ? a.tags : [];
  const serviceTag = tags.find((t) => /^service[:=]/i.test(t));
  return {
    source: 'opsgenie',
    externalId: String(a.alertId ?? a.alias),
    title: String(a.message ?? 'Opsgenie alert'),
    description: String(a.description ?? a.message ?? ''),
    services: serviceTag ? [slug(serviceTag.split(/[:=]/)[1]!)] : a.entity ? [slug(String(a.entity))] : [],
    symptoms: normalizeList(tags.filter((t) => t !== serviceTag).map(slug)),
    severity: sev(a.priority),
    url: a.alertId ? `https://app.opsgenie.com/alert/detail/${a.alertId}` : undefined,
  };
}

/** incident.io: public_incident.incident_created_v2. */
export function fromIncidentIo(body: Json): ExternalIncident | null {
  if (!String(body.event_type ?? '').startsWith('public_incident.incident_created')) return null;
  const i = body['public_incident.incident_created_v2']?.incident ?? body.incident ?? {};
  const affected: string[] = (i.custom_field_entries ?? [])
    .filter((c: Json) => /service|component|system/i.test(c.custom_field?.name ?? ''))
    .flatMap((c: Json) => (c.values ?? []).map((v: Json) => v.value_catalog_entry?.name ?? v.value_option?.value ?? v.value_text))
    .filter(Boolean);
  return {
    source: 'incidentio',
    externalId: String(i.id),
    title: String(i.name ?? 'incident.io incident'),
    description: String(i.summary ?? i.name ?? ''),
    services: affected.map(slug),
    symptoms: [],
    severity: sev(i.severity?.name),
    url: i.permalink,
  };
}

/** Anything else: { id, title, description?, service?|services?, tags?, severity? }. */
export function fromGeneric(body: Json): ExternalIncident | null {
  if (!body.id || !body.title) return null;
  const services = Array.isArray(body.services) ? body.services : body.service ? [body.service] : [];
  return {
    source: 'generic',
    externalId: String(body.id),
    title: String(body.title),
    description: String(body.description ?? body.title),
    services: services.map((s: unknown) => slug(String(s))),
    symptoms: normalizeList((Array.isArray(body.tags) ? body.tags : []).map((t: unknown) => slug(String(t)))),
    severity: sev(body.severity),
    url: body.url,
  };
}

export function detectSource(body: Json): IncidentSource {
  if (body.event?.event_type) return 'pagerduty';
  if (body.alert && body.action) return 'opsgenie';
  if (String(body.event_type ?? '').startsWith('public_incident.')) return 'incidentio';
  return 'generic';
}

export function normalizeIncident(body: Json, source?: IncidentSource): ExternalIncident | null {
  switch (source ?? detectSource(body)) {
    case 'pagerduty':
      return fromPagerDuty(body);
    case 'opsgenie':
      return fromOpsgenie(body);
    case 'incidentio':
      return fromIncidentIo(body);
    default:
      return fromGeneric(body);
  }
}
