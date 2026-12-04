import type { FastifyPluginAsync } from 'fastify';
import type { RowDataPacket } from 'mysql2';
import { z } from 'zod';
import { pool } from '../db.js';
import { sendErr, scopedResellerId } from '../authz.js';
import { requireUser } from '../session.js';
import {
  mergeAccessPhpPathIntoSettings,
  parseAccessPhpPath,
} from '../lib/extension-packager.js';

const putSchema = z.object({
  access_php_path: z
    .string()
    .trim()
    .max(512)
    .refine(
      (v) => !v || v.startsWith('/') || /^https?:\/\//i.test(v),
      'Path must start with / or https://',
    ),
});

export const accessButtonsRoutes: FastifyPluginAsync = async (app) => {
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

      const settings = mergeAccessPhpPathIntoSettings(rows[0].settings, body.access_php_path);
      await pool.query('UPDATE resellers SET settings = ? WHERE id = ?', [
        JSON.stringify(settings),
        id,
      ]);

      return {
        success: true,
        item: {
          reseller_id: id,
          access_php_path: parseAccessPhpPath(settings) || '',
        },
      };
    } catch (err) {
      return sendErr(reply, err);
    }
  });
};
