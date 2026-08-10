import { createFileRoute } from '@tanstack/react-router'
import LocalDevPage from '../LocalDevPage'

type LocalDevSearch = {
  callback?: string
  mode?: 'link' | 'dev' | 'pull' | 'push'
  workspace?: string
  gadget?: number
  project?: string
}

export const Route = createFileRoute('/local-dev')({
  component: LocalDevRoute,
  validateSearch: (search: Record<string, unknown>): LocalDevSearch => ({
    callback: typeof search.callback === 'string' ? search.callback : undefined,
    mode: search.mode === 'link' || search.mode === 'dev' ||
      search.mode === 'pull' || search.mode === 'push' ? search.mode : undefined,
    workspace: typeof search.workspace === 'string' ? search.workspace : undefined,
    gadget: typeof search.gadget === 'string' && search.gadget !== ''
      ? Number(search.gadget)
      : typeof search.gadget === 'number' ? search.gadget : undefined,
    project: typeof search.project === 'string' ? search.project : undefined,
  }),
})

function LocalDevRoute() {
  return <LocalDevPage search={Route.useSearch()} />
}
