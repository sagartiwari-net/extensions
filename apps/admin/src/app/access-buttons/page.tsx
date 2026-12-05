'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckIcon, ClipboardIcon, SaveIcon } from 'lucide-react';

import { PageHeader } from '@/components/page-header';
import { Shell } from '@/components/shell';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useMe } from '@/hooks/use-me';
import { api } from '@/lib/api';

type Reseller = { id: number; slug: string; name: string };

type ToolRow = { id: number; tool_key: string; name: string; status: string };

type AccessConfig = {
  reseller_id: number;
  slug: string;
  name: string;
  access_php_path: string;
  extension_download_url: string;
  extension_version: string;
  extension_build_id: string;
  indicator_id: string;
  tools: ToolRow[];
};

function escapeAttr(s: string) {
  return String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}

function escapeHtml(s: string) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function escapeJsString(s: string) {
  return String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

function buildSnippet(opts: {
  actionPath: string;
  downloadUrl: string;
  slug: string;
  indicatorId: string;
  expectedVersion: string;
  expectedBuildId: string;
  tools: ToolRow[];
}) {
  const path = opts.actionPath.trim() || '/users/extaccess.php';
  const download = opts.downloadUrl.trim() || '#';
  const buttons = opts.tools
    .map(
      (t) =>
        `<button type="button" class="access-btn" data-tool-key="${escapeAttr(t.tool_key)}">Access ${escapeHtml(t.name)}</button>`,
    )
    .join('');

  return `<style type="text/css">
.tm-tools { max-width: 560px; margin: 40px auto; text-align: center; font-family: system-ui, sans-serif; }
.tm-tools .access-btn, .tm-tools .tm-download-btn {
  display: block; width: 70%; margin: 12px auto; padding: 12px 0;
  font-size: 16px; font-weight: 600; border: none; border-radius: 8px;
  background: #fff; color: #4a6baf; box-shadow: 0 4px 12px rgba(0,0,0,.1);
  cursor: pointer; text-decoration: none;
}
.tm-tools .access-btn:hover, .tm-tools .tm-download-btn:hover { background: #4a6baf; color: #fff; }
.tm-tools .tm-download-btn { background: #4a6baf; color: #fff; }
.tm-tools .tm-download-btn:hover { background: #3a5690; }
.tm-tools .tm-msg { color: #555; font-size: 14px; line-height: 1.45; margin: 0 16px 8px; }
.tm-tools .tm-tools-list { display: none; }
.tm-tools.tm-ready .tm-install { display: none; }
.tm-tools.tm-ready .tm-tools-list { display: block; }
</style>
<div class="tm-tools" id="tm-tools-root"
  data-slug="${escapeAttr(opts.slug)}"
  data-indicator="${escapeAttr(opts.indicatorId)}"
  data-expect="${escapeAttr(opts.expectedVersion)}"
  data-build="${escapeAttr(opts.expectedBuildId)}"
  data-download="${escapeAttr(download)}"
  data-action="${escapeAttr(path)}">
  <div class="tm-install">
    <p class="tm-msg">Install the latest access extension first. Remove any old extension from <code>chrome://extensions</code>, then download and Load unpacked.</p>
    <a class="tm-download-btn" id="tm-download-link" href="${escapeAttr(download)}" target="_blank" rel="noopener">Download extension</a>
  </div>
  <div class="tm-tools-list">${buttons}</div>
</div>
<script>
(function () {
  var root = document.getElementById('tm-tools-root');
  if (!root) return;
  var slug = root.getAttribute('data-slug') || '';
  var indicatorId = root.getAttribute('data-indicator') || ('oneclk-v2-' + slug);
  var expectVer = root.getAttribute('data-expect') || '';
  var expectBuild = root.getAttribute('data-build') || '';
  var download = root.getAttribute('data-download') || '#';
  var action = root.getAttribute('data-action') || '/users/extaccess.php';
  var link = document.getElementById('tm-download-link');
  if (link) link.href = download;

  function extensionReady() {
    var el = document.getElementById(indicatorId);
    if (!el) return false;
    var gotVer = el.getAttribute('data-version') || (el.dataset && el.dataset.version) || '';
    var gotBuild = el.getAttribute('data-build') || (el.dataset && el.dataset.build) || '';
    // Prefer build_id (changes every Generate). Fallback to version.
    if (expectBuild) return !!gotBuild && String(gotBuild) === String(expectBuild);
    if (!gotVer) return false;
    if (!expectVer) return true;
    return String(gotVer) === String(expectVer);
  }

  function applyGate() {
    if (extensionReady()) root.classList.add('tm-ready');
    else root.classList.remove('tm-ready');
  }

  // Live required build from panel — after My extension → Generate, no HTML re-paste needed
  function refreshGate() {
    try {
      fetch('https://panel.1clkaccess.store/api/extensions/member-gate?client_slug=' + encodeURIComponent(slug) + '&_=' + Date.now(), {
        credentials: 'omit',
        cache: 'no-store'
      }).then(function (r) { return r.json(); }).then(function (j) {
        var item = j && j.item;
        if (!item) return;
        if (item.build_id) {
          expectBuild = String(item.build_id);
          root.setAttribute('data-build', expectBuild);
        }
        if (item.version) {
          expectVer = String(item.version);
          root.setAttribute('data-expect', expectVer);
        }
        if (item.download_url) {
          download = String(item.download_url);
          root.setAttribute('data-download', download);
          if (link) link.href = download;
        }
        if (item.indicator_id) {
          indicatorId = String(item.indicator_id);
          root.setAttribute('data-indicator', indicatorId);
        }
        applyGate();
      }).catch(function () {});
    } catch (e) {}
  }

  refreshGate();
  applyGate();
  setInterval(applyGate, 1000);
  setInterval(refreshGate, 15000);

  root.addEventListener('click', function (ev) {
    var btn = ev.target && ev.target.closest ? ev.target.closest('.access-btn') : null;
    if (!btn || !root.contains(btn)) return;
    if (!extensionReady()) {
      applyGate();
      return;
    }
    var key = btn.getAttribute('data-tool-key');
    if (!key) return;
    var form = document.createElement('form');
    form.method = 'POST';
    form.action = action;
    var i = document.createElement('input');
    i.type = 'hidden';
    i.name = 'tool_key';
    i.value = key;
    form.appendChild(i);
    document.body.appendChild(form);
    form.submit();
  });
})();
</script>`;
}

export default function AccessButtonsPage() {
  const { user, loading } = useMe();
  const isMaster = user?.role === 'master';
  const [resellers, setResellers] = useState<Reseller[]>([]);
  const [resellerId, setResellerId] = useState('');
  const [config, setConfig] = useState<AccessConfig | null>(null);
  const [path, setPath] = useState('/users/extaccess.php');
  const [downloadUrl, setDownloadUrl] = useState('');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  const loadResellers = useCallback(() => {
    if (!user) return;
    api<{ items: Reseller[] }>('/api/resellers')
      .then((r) => {
        setResellers(r.items);
        setResellerId((cur) => {
          if (cur) return cur;
          if (user.role === 'reseller' && user.reseller_id) return String(user.reseller_id);
          return r.items[0] ? String(r.items[0].id) : '';
        });
      })
      .catch((e) => setError(e instanceof Error ? e.message : 'Failed'));
  }, [user]);

  const loadConfig = useCallback(() => {
    if (!resellerId) return;
    setError('');
    api<{ item: AccessConfig }>(`/api/resellers/${resellerId}/access-buttons`)
      .then((r) => {
        setConfig(r.item);
        setPath(r.item.access_php_path || '/users/extaccess.php');
        setDownloadUrl(r.item.extension_download_url || '');
        setSelected(new Set());
      })
      .catch((e) => setError(e instanceof Error ? e.message : 'Failed'));
  }, [resellerId]);

  useEffect(() => {
    if (user) loadResellers();
  }, [user, loadResellers]);

  useEffect(() => {
    if (resellerId) loadConfig();
  }, [resellerId, loadConfig]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = config?.tools || [];
    if (!q) return list;
    return list.filter(
      (t) => t.name.toLowerCase().includes(q) || t.tool_key.toLowerCase().includes(q),
    );
  }, [config, query]);

  const selectedTools = useMemo(() => {
    const list = config?.tools || [];
    return list.filter((t) => selected.has(t.id));
  }, [config, selected]);

  const snippet = useMemo(() => {
    if (!config || !selectedTools.length) return '';
    return buildSnippet({
      actionPath: path,
      downloadUrl,
      slug: config.slug,
      indicatorId: config.indicator_id,
      expectedVersion: config.extension_version,
      expectedBuildId: config.extension_build_id || '',
      tools: selectedTools,
    });
  }, [config, path, downloadUrl, selectedTools]);

  function toggle(id: number) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function selectAllFiltered() {
    setSelected((prev) => {
      const next = new Set(prev);
      for (const t of filtered) next.add(t.id);
      return next;
    });
  }

  function clearSelection() {
    setSelected(new Set());
  }

  async function saveSettings() {
    if (!resellerId) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await api(`/api/resellers/${resellerId}/access-buttons`, {
        method: 'PUT',
        body: JSON.stringify({
          access_php_path: path.trim(),
          extension_download_url: downloadUrl.trim(),
        }),
      });
      setMessage('Saved access path + download URL');
      loadConfig();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Save failed');
    } finally {
      setBusy(false);
    }
  }

  async function copySnippet() {
    if (!selectedTools.length) {
      setError('Select at least one tool');
      return;
    }
    if (!downloadUrl.trim()) {
      setError('Set extension download URL first (where members get the ZIP)');
      return;
    }
    try {
      await navigator.clipboard.writeText(snippet);
      setCopied(true);
      setMessage('Button HTML copied — paste into aMember. Re-generate ZIP then members see download until they install the new pack.');
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError('Clipboard blocked — select the preview and copy manually');
    }
  }

  if (loading || !user) {
    return (
      <Shell user={{ username: '…', role: 'reseller' }}>
        <p className="text-sm text-muted-foreground">Loading…</p>
      </Shell>
    );
  }

  return (
    <Shell user={user}>
      <PageHeader
        title="Access buttons"
        description="Gate tool buttons until the current extension is installed. Members see Download first, then Access."
      />

      {isMaster ? (
        <div className="mb-4 flex max-w-md flex-col gap-1.5">
          <Label htmlFor="reseller">Reseller</Label>
          <select
            id="reseller"
            className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
            value={resellerId}
            onChange={(e) => setResellerId(e.target.value)}
          >
            {resellers.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name} ({r.slug})
              </option>
            ))}
          </select>
        </div>
      ) : null}

      {error ? <p className="mb-3 text-sm text-destructive">{error}</p> : null}
      {message ? <p className="mb-3 text-sm text-muted-foreground">{message}</p> : null}

      {config ? (
        <p className="mb-3 text-xs text-muted-foreground">
          Current pack <code>v{config.extension_version}</code>
          {config.extension_build_id ? (
            <>
              {' '}
              · build <code>{config.extension_build_id}</code>
            </>
          ) : null}{' '}
          · indicator <code>{config.indicator_id}</code>. After My extension → Generate, members
          auto-see Download (page polls panel — no HTML re-paste).
        </p>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">1. Paths</CardTitle>
            <CardDescription>
              <code className="text-xs">form.action</code> for launch + URL for the Download
              button (ZIP page / member install page).
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="path">Access script (form.action)</Label>
              <Input
                id="path"
                value={path}
                onChange={(e) => setPath(e.target.value)}
                placeholder="/users/exttest.php"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="dl">Extension download URL</Label>
              <Input
                id="dl"
                value={downloadUrl}
                onChange={(e) => setDownloadUrl(e.target.value)}
                placeholder="https://seogroupsbuy.com/users/extension-download"
              />
            </div>
            <Button type="button" disabled={busy || !resellerId} onClick={() => void saveSettings()}>
              <SaveIcon />
              Save
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">2. Pick tools</CardTitle>
            <CardDescription>
              {config
                ? `${config.tools.length} tools · ${selected.size} selected`
                : 'Loading tools…'}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <Input
              placeholder="Filter by name or key…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" size="sm" onClick={selectAllFiltered}>
                Select filtered
              </Button>
              <Button type="button" variant="outline" size="sm" onClick={clearSelection}>
                Clear
              </Button>
            </div>
            <div className="max-h-72 overflow-y-auto rounded-md border">
              {filtered.length === 0 ? (
                <p className="p-3 text-sm text-muted-foreground">No tools match.</p>
              ) : (
                <ul className="divide-y">
                  {filtered.map((t) => (
                    <li key={t.id}>
                      <label className="flex cursor-pointer items-center gap-2 px-3 py-2 text-sm hover:bg-muted/50">
                        <input
                          type="checkbox"
                          checked={selected.has(t.id)}
                          onChange={() => toggle(t.id)}
                        />
                        <span className="min-w-0 flex-1 truncate font-medium">{t.name}</span>
                        <code className="shrink-0 text-xs text-muted-foreground">{t.tool_key}</code>
                      </label>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </CardContent>
        </Card>
      </div>

      <Card className="mt-4">
        <CardHeader className="flex flex-row items-start justify-between gap-3 space-y-0">
          <div>
            <CardTitle className="text-base">3. Copy button HTML</CardTitle>
            <CardDescription>
              Without the matching extension version → Download CTA. With it → Access buttons.
            </CardDescription>
          </div>
          <Button
            type="button"
            disabled={!selectedTools.length}
            onClick={() => void copySnippet()}
          >
            {copied ? <CheckIcon /> : <ClipboardIcon />}
            {copied ? 'Copied' : 'Copy HTML'}
          </Button>
        </CardHeader>
        <CardContent>
          <Textarea
            readOnly
            className="min-h-64 font-mono text-xs"
            value={selectedTools.length ? snippet : 'Select tools above to preview HTML…'}
          />
        </CardContent>
      </Card>
    </Shell>
  );
}
