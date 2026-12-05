import type { FastifyPluginAsync } from 'fastify';
import type { RowDataPacket } from 'mysql2';
import { z } from 'zod';
import { pool } from '../db.js';
import { sendErr, scopedResellerId } from '../authz.js';
import { requireUser } from '../session.js';
import {
  buildIdFromFileHashes,
  mergeAccessButtonsIntoSettings,
  parseAccessPhpPath,
  parseBrandSettings,
  parseExtensionBuildId,
  parseExtensionDownloadUrl,
} from '../lib/extension-packager.js';

const putSchema = z.object({
  access_php_path: z
    .string()
    .trim()
    .max(512)
    .refine(
      (v) => !v || v.startsWith('/') || /^https?:\/\//i.test(v),
      'Path must start with / or https://',
    )
    .optional(),
  extension_download_url: z
    .string()
    .trim()
    .max(1024)
    .refine(
      (v) => !v || v.startsWith('/') || /^https?:\/\//i.test(v),
      'Download URL must start with / or https://',
    )
    .optional(),
});

export const accessButtonsRoutes: FastifyPluginAsync = async (app) => {
  /**
   * Public — member page snippet polls this so Access buttons stay in sync
   * after a new ZIP is generated (without re-pasting HTML every time).
   */
  app.get('/api/extensions/member-gate', async (req, reply) => {
    // Member aMember pages call this from the browser — allow any origin (public, no cookies).
    reply.header('Access-Control-Allow-Origin', '*');
    reply.header('Cache-Control', 'no-store');
    try {
      const slug = String((req.query as { client_slug?: string }).client_slug || '')
        .trim()
        .toLowerCase();
      if (!slug) {
        return reply.code(400).send({ success: false, message: 'client_slug required' });
      }
      const [rows] = await pool.query<RowDataPacket[]>(
        'SELECT id, slug, name, settings FROM resellers WHERE slug = ? AND is_active = 1 LIMIT 1',
        [slug],
      );
      const row = rows[0];
      if (!row) return reply.code(404).send({ success: false, message: 'Unknown client' });
      const brand = parseBrandSettings(row.settings, row.slug, row.name);
      const download =
        parseExtensionDownloadUrl(row.settings) ||
        brand.membership_home ||
        '';
      const [regs] = await pool.query<RowDataPacket[]>(
        `SELECT file_hashes FROM extension_registrations
         WHERE reseller_id = ? AND is_active = 1 LIMIT 1`,
        [row.id],
      );
      let hashes: Record<string, string> = {};
      try {
        const raw = regs[0]?.file_hashes;
        hashes = typeof raw === 'string' ? JSON.parse(raw) : raw || {};
      } catch {
        hashes = {};
      }
      const buildId =
        parseExtensionBuildId(row.settings) ||
        brand.build_id ||
        buildIdFromFileHashes(hashes) ||
        '';
      return {
        success: true,
        item: {
          slug: row.slug,
          indicator_id: `oneclk-v2-${row.slug}`,
          version: brand.version || '1.0.0',
          build_id: buildId,
          download_url: download,
          name: brand.name || row.name,
        },
      };
    } catch (err) {
      return sendErr(reply, err);
    }
  });

  app.get('/api/resellers/:id/access-buttons', async (req, reply) => {
    try {
      const user = requireUser(req);
      const id = Number((req.params as { id: string }).id);
      scopedResellerId(user, id);

      const [rows] = await pool.query<RowDataPacket[]>(
        'SELECT id, slug, name, settings FROM resellers WHERE id = ? LIMIT 1',
        [id],
      );
      const row = rows[0];
      if (!row) return reply.code(404).send({ success: false, message: 'Reseller not found' });

      const brand = parseBrandSettings(row.settings, row.slug, row.name);
      const [tools] = await pool.query<RowDataPacket[]>(
        `SELECT id, tool_key, name, status
         FROM tools
         WHERE reseller_id = ?
         ORDER BY name ASC`,
        [id],
      );

      return {
        success: true,
        item: {
          reseller_id: row.id,
          slug: row.slug,
          name: row.name,
          access_php_path: parseAccessPhpPath(row.settings) || '/users/extaccess.php',
          extension_download_url:
            parseExtensionDownloadUrl(row.settings) || brand.membership_home || '',
          extension_version: brand.version || '1.0.0',
          extension_build_id: parseExtensionBuildId(row.settings) || brand.build_id || '',
          indicator_id: `oneclk-v2-${row.slug}`,
          tools: tools.map((t) => ({
            id: t.id,
            tool_key: t.tool_key,
            name: t.name,
            status: t.status,
          })),
        },
      };
    } catch (err) {
      return sendErr(reply, err);
    }
  });

  app.put('/api/resellers/:id/access-buttons', async (req, reply) => {
    try {
      const user = requireUser(req);
      const id = Number((req.params as { id: string }).id);
      scopedResellerId(user, id);
      const body = putSchema.parse(req.body);

      const [rows] = await pool.query<RowDataPacket[]>(
        'SELECT id, settings FROM resellers WHERE id = ? LIMIT 1',
        [id],
      );
      if (!rows[0]) return reply.code(404).send({ success: false, message: 'Reseller not found' });

      const settings = mergeAccessButtonsIntoSettings(rows[0].settings, {
        access_php_path: body.access_php_path,
        extension_download_url: body.extension_download_url,
      });
      await pool.query('UPDATE resellers SET settings = ? WHERE id = ?', [
        JSON.stringify(settings),
        id,
      ]);

      return {
        success: true,
        item: {
          reseller_id: id,
          access_php_path: parseAccessPhpPath(settings) || '',
          extension_download_url: parseExtensionDownloadUrl(settings) || '',
        },
      };
    } catch (err) {
      return sendErr(reply, err);
    }
  });
};
