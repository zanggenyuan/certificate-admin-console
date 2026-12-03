import type { FastifyPluginAsync } from 'fastify';
import { many } from '../db/index.ts';

interface CourseCountsRow {
  id: number;
  title: string;
  completed: number | null;
  in_progress: number | null;
  active_certified: number | null;
}

const COURSES_WITH_COUNTS = `
  SELECT co.id, co.title,
         SUM(CASE WHEN e.status = 'COMPLETED' THEN 1 ELSE 0 END) AS completed,
         SUM(CASE WHEN e.status = 'IN_PROGRESS' THEN 1 ELSE 0 END) AS in_progress,
         SUM(CASE WHEN e.status = 'COMPLETED' AND EXISTS (
               SELECT 1 FROM certificates c
                WHERE c.tenant_id = e.tenant_id AND c.learner_id = e.learner_id
                  AND c.course_id = e.course_id AND c.status = 'ACTIVE') THEN 1 ELSE 0 END) AS active_certified
    FROM courses co
    LEFT JOIN enrollments e ON e.course_id = co.id AND e.tenant_id = co.tenant_id
   WHERE co.tenant_id = ?
   GROUP BY co.id
   ORDER BY co.title, co.id`;

export function coursesRoutes(): FastifyPluginAsync {
  return async (app) => {
    /** Courses of the actor's tenant with enrollment counts (feeds filters and the bulk-issue picker). */
    app.get('/api/courses', async (request) => {
      const rows = many<CourseCountsRow>(app.db.prepare(COURSES_WITH_COUNTS).all(request.actor.tenantId));
      return {
        items: rows.map((row) => ({
          id: row.id,
          title: row.title,
          enrollmentCounts: {
            completed: row.completed ?? 0,
            inProgress: row.in_progress ?? 0,
            activeCertified: row.active_certified ?? 0,
          },
        })),
      };
    });
  };
}
