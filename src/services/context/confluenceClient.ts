import api, { route } from '@forge/api';
import { ContextHttpError, SITE_BASE } from './jiraClient';

export interface ConfluencePageResponse {
  id?: string;
  title?: string;
  createdAt?: string;
  version?: {
    createdAt?: string;
    number?: number;
  };
  _links?: {
    webui?: string;
    base?: string;
  };
}

export interface ConfluenceSpec {
  key: string;
  title: string;
  lastUpdated: string;
  url: string;
}

function normalizeBase(siteBase: string): string {
  return siteBase.replace(/\/+$/, '');
}

export function mapConfluencePage(
  page: ConfluencePageResponse,
  pageId: string,
  fallbackUrl?: string,
  siteBase: string = SITE_BASE
): ConfluenceSpec {
  const base = normalizeBase(siteBase);
  const webui = page._links?.webui;
  let url: string;

  if (typeof webui === 'string' && webui.length > 0) {
    if (webui.startsWith('http://') || webui.startsWith('https://')) {
      url = webui;
    } else if (webui.startsWith('/wiki/')) {
      url = `${base}${webui}`;
    } else {
      const path = webui.startsWith('/') ? webui : `/${webui}`;
      url = `${base}/wiki${path}`;
    }
  } else {
    url = fallbackUrl ?? `${base}/wiki/pages/viewpage.action?pageId=${pageId}`;
  }

  return {
    key: page.id ? String(page.id) : pageId,
    title: typeof page.title === 'string' && page.title.trim().length > 0
      ? page.title.trim()
      : `Page ${pageId}`,
    lastUpdated: page.version?.createdAt ?? page.createdAt ?? '',
    url,
  };
}

export async function fetchConfluenceSpec(
  pageId: string,
  fallbackUrl?: string,
  siteBase: string = SITE_BASE
): Promise<ConfluenceSpec> {
  const endpoint = `/wiki/api/v2/pages/${pageId}`;
  const res = await api.asApp().requestConfluence(
    route`/wiki/api/v2/pages/${pageId}`,
    { headers: { Accept: 'application/json' } }
  );
  console.log(`[contextpulse] confluence GET ${endpoint} -> ${res.status}`);

  if (!res.ok) {
    throw new ContextHttpError('confluence', res.status, endpoint);
  }

  const page = (await res.json()) as ConfluencePageResponse;
  return mapConfluencePage(page, pageId, fallbackUrl, siteBase);
}
