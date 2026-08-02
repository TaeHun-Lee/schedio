/** Cloudflare Worker entry point for the vinext-starter template. */
import { handleImageOptimization, DEFAULT_DEVICE_SIZES, DEFAULT_IMAGE_SIZES } from "vinext/server/image-optimization";
import handler from "vinext/server/app-router-entry";
import { observedSchedulerTick } from "@/lib/server/executionService";
import { processDataLifecycleJobs, runRetentionSweep } from "@/lib/server/dataLifecycle";
import { assertTrustedCloudflareSchedulerTick } from "@/lib/schedulerHeartbeat";

interface Env {
  ASSETS: Fetcher;
  DB: D1Database;
  ARTIFACTS: R2Bucket;
  IMAGES: {
    input(stream: ReadableStream): {
      transform(options: Record<string, unknown>): {
        output(options: { format: string; quality: number }): Promise<{ response(): Response }>;
      };
    };
  };
}

interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException(): void;
}

interface ScheduledController {
  scheduledTime: number;
  cron: string;
}

// Image security config. SVG sources with .svg extension auto-skip the
// optimization endpoint on the client side (served directly, no proxy).
// To route SVGs through the optimizer (with security headers), set
// dangerouslyAllowSVG: true in next.config.js and uncomment below:
// const imageConfig: ImageConfig = { dangerouslyAllowSVG: true };

const worker = {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/_vinext/image") {
      const allowedWidths = [...DEFAULT_DEVICE_SIZES, ...DEFAULT_IMAGE_SIZES];
      return handleImageOptimization(request, {
        fetchAsset: (path) => env.ASSETS.fetch(new Request(new URL(path, request.url))),
        transformImage: async (body, { width, format, quality }) => {
          const result = await env.IMAGES.input(body).transform(width > 0 ? { width } : {}).output({ format, quality });
          return result.response();
        },
      }, allowedWidths);
    }

    return handler.fetch(request, env, ctx);
  },
  async scheduled(
    controller: ScheduledController,
    _env: Env,
    ctx: ExecutionContext,
  ) {
    const scheduledAt = new Date(controller.scheduledTime);
    const attempt = {
      scheduledAt: scheduledAt.toISOString(),
      runtime: "cloudflare_scheduled" as const,
      driverId: "cloudflare-cron-v1",
    };
    assertTrustedCloudflareSchedulerTick(attempt);
    ctx.waitUntil(
      Promise.all([
        observedSchedulerTick(attempt),
        processDataLifecycleJobs(scheduledAt.toISOString()),
        scheduledAt.getUTCHours() === 3 && scheduledAt.getUTCMinutes() === 0
          ? runRetentionSweep(scheduledAt)
          : Promise.resolve(undefined),
      ])
        .then(([tick, dataLifecycle, retention]) => {
          console.log(JSON.stringify({
            level: "info",
            event: "scheduler_tick",
            cron: controller.cron,
            observationId: tick.observation.id,
            ...tick.counts,
            dataLifecycle,
            retention,
          }));
        })
        .catch(() => {
          console.error(JSON.stringify({
            level: "error",
            event: "scheduler_tick_failed",
            cron: controller.cron,
          }));
        }),
    );
  },
};

export default worker;
