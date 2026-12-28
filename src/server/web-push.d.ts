/** Only the parts of web-push this app uses. The package has no types of its own. */
declare module "web-push" {
  export function generateVAPIDKeys(): { publicKey: string; privateKey: string };
  export function sendNotification(
    device: { endpoint: string; keys: { p256dh: string; auth: string } }, payload: string,
    options: { vapidDetails: { subject: string; publicKey: string; privateKey: string }; TTL?: number; timeout?: number },
  ): Promise<{ statusCode: number }>;
}
