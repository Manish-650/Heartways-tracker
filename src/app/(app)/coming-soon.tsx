import { Card, EmptyState, PageHeader } from "@/components/ui";

/** Honest placeholder for sections scheduled in later milestones. */
export function ComingSoon({ title, milestone, items }: { title: string; milestone: number; items: string[] }) {
  return (
    <>
      <PageHeader title={title} />
      <Card>
        <EmptyState
          title={`Arrives in Milestone ${milestone}`}
          body="This section isn't built yet. The database tables and calculations behind it already exist and are tested."
        />
        <ul className="mx-auto max-w-md list-disc space-y-1 px-10 pb-10 text-sm text-slate-600">
          {items.map((i) => (
            <li key={i}>{i}</li>
          ))}
        </ul>
      </Card>
    </>
  );
}
