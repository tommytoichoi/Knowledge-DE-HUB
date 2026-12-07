import { Link } from '@tanstack/react-router'
import { ArrowRight, Library } from 'lucide-react'
import { EmptyState, PageHeader } from '@/components/empty-state'
import { primaryAction } from '@/features/admin-content/components'
export function AdminHomePage() {
  return (
    <>
      <PageHeader eyebrow="Admin" title="Overview" />
      <EmptyState
        icon={Library}
        title="Prepare the next chapter"
        description="Create draft books, organize chapters and publish them to the learner shelf."
      >
        <Link to="/admin/books" className={primaryAction}>
          Manage books
          <ArrowRight className="size-4" aria-hidden="true" />
        </Link>
      </EmptyState>
    </>
  )
}
