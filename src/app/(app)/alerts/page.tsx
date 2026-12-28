import { markRead, openNotice } from "@/app/actions";
import { ActionButton } from "@/components/action-button";
import { PushCard } from "@/components/push";
import { Empty, LogLine, Page } from "@/components/parts";
import { Card } from "@/components/ui/card";
import { getDb } from "@/db";
import { moment } from "@/domain/format";
import { pushPublicKey } from "@/server/push";
import { myNotifications } from "@/server/queries";
import { requireActor } from "@/server/session";

export const metadata = { title: "Notifications" };
export default async function Notifications() {
  const a = await requireActor(), db = await getDb(), rows = await myNotifications(db, a);
  return (
    <Page narrow title="Notifications" actions={rows.some((n) => !n.readAt) && <ActionButton variant="outline" action={markRead} done="All marked as read">Mark all as read</ActionButton>}>
      <PushCard publicKey={await pushPublicKey(db)} />
      {rows.length ? <Card className="py-0"><ul className="divide-y">{rows.map((n) => <li key={n.id}>
        <ActionButton variant="ghost" action={openNotice.bind(null, { id: n.id })} className="h-auto w-full items-start justify-start rounded-none px-(--card-spacing) py-3 text-left font-normal whitespace-normal md:h-auto">
          <LogLine text={n.title} about={n.investee} unread={!n.readAt} meta={moment(n.createdAt)} badge={!n.readAt && <span className="ml-1 inline-block size-2 rounded-full bg-primary align-middle"><span className="sr-only">Unread</span></span>} />
        </ActionButton></li>)}</ul></Card> : <Empty>Nothing yet. Alerts, reports and verified payments on your deals appear here.</Empty>}
    </Page>
  );
}
