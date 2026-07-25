export interface ExecutionNotification {
  automationId: string;
  runId: string;
  status: "succeeded" | "failed" | "review_required";
  title: string;
}

export interface NotificationAdapter {
  send(notification: ExecutionNotification): Promise<void>;
}

async function configuredWebhookAdapter(): Promise<NotificationAdapter | undefined> {
  const { getRuntimeEnv } = await import("@/lib/server/runtimeEnv");
  const url = getRuntimeEnv().SCHEDIO_NOTIFICATION_WEBHOOK_URL?.trim();
  if (!url) return undefined;
  return {
    async send(notification) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 5_000);
      try {
        const response = await fetch(url, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(notification),
          signal: controller.signal,
        });
        if (!response.ok) throw new Error("NOTIFICATION_DELIVERY_FAILED");
      } finally {
        clearTimeout(timeout);
      }
    },
  };
}

export async function notifyBestEffort(
  notification: ExecutionNotification,
  adapter?: NotificationAdapter,
) {
  const selectedAdapter = adapter ?? await configuredWebhookAdapter();
  if (!selectedAdapter) {
    return { delivered: false, reason: "not_configured" as const };
  }
  try {
    await selectedAdapter.send(notification);
    return { delivered: true as const };
  } catch {
    console.error(JSON.stringify({
      level: "error",
      event: "notification_delivery_failed",
      automationId: notification.automationId,
      runId: notification.runId,
      status: notification.status,
    }));
    return { delivered: false as const, reason: "delivery_failed" as const };
  }
}
