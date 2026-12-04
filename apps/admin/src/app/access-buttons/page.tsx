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

function buildSnippet(actionPath: string, tools: ToolRow[]) {
  const path = actionPath.trim() || '/users/extaccess.php';
  const buttons = tools
    .map(
      (t) =>
        `<button class="access-btn" data-tool-key="${escapeAttr(t.tool_key)}">Access ${escapeHtml(t.name)}</button>`,
    )
    .join('');
  return `<style type="text/css">.tm-tools { max-width: 560px; margin: 40px auto; text-align: center; }
  .tm-tools .access-btn {
    display: block; width: 70%; margin: 12px auto; padding: 12px 0;
    font-size: 16px; font-weight: 600; border: none; border-radius: 8px;
    background: #fff; color: #4a6baf; box-shadow: 0 4px 12px rgba(0,0,0,.1);
    cursor: pointer;
  }
  .tm-tools .access-btn:hover { background: #4a6baf; color: #fff; }
</style>
<div class="tm-tools">${buttons}</div>
<script>
document.querySelectorAll('.access-btn').forEach(function (btn) {
  btn.addEventListener('click', function () {
    var key = btn.getAttribute('data-tool-key');
    if (!key) return;
    var form = document.createElement('form');
    form.method = 'POST';
    form.action = '${escapeJsString(path)}';
    var i = document.createElement('input');
    i.type = 'hidden';
    i.name = 'tool_key';
    i.value = key;
    form.appendChild(i);
    document.body.appendChild(form);
    form.submit();
  });
});
</script>`;
}

export default function AccessButtonsPage() {
  const { user, loading } = useMe();
  const isMaster = user?.role === 'master';
  const [resellers, setResellers] = useState<Reseller[]>([]);
  const [resellerId, setResellerId] = useState('');
  const [config, setConfig] = useState<AccessConfig | null>(null);
  const [path, setPath] = useState('/users/extaccess.php');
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

  const snippet = useMemo(() => buildSnippet(path, selectedTools), [path, selectedTools]);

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

  async function savePath() {
    if (!resellerId) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await api(`/api/resellers/${resellerId}/access-buttons`, {
        method: 'PUT',
        body: JSON.stringify({ access_php_path: path.trim() }),
      });
      setMessage(`Saved form.action path: ${path.trim()}`);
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
    try {
      await navigator.clipboard.writeText(snippet);
      setCopied(true);
      setMessage('Button HTML copied — paste into aMember page / custom HTML.');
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
        description="Save your aMember access PHP path, pick tools, copy ready-to-paste button HTML."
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

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">1. Access script path</CardTitle>
            <CardDescription>
              This becomes <code className="text-xs">form.action</code> in the snippet — e.g.{' '}
              <code className="text-xs">/users/exttest.php</code> or{' '}
              <code className="text-xs">/member/extaccess.php</code>
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="path">form.action</Label>
              <Input
                id="path"
                value={path}
                onChange={(e) => setPath(e.target.value)}
                placeholder="/users/extaccess.php"
              />
            </div>
            <Button type="button" disabled={busy || !resellerId} onClick={() => void savePath()}>
              <SaveIcon />
              Save path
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
              Paste into aMember custom HTML / content page. Keys are already prefixed for this
              reseller.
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
