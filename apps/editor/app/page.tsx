'use client'

import { generateId, GuideNode, saveAsset, ScanNode, useScene } from '@pascal-app/core'
import {
  Editor,
  type SidebarTab,
  useUploadStore,
  ViewerToolbarLeft,
  ViewerToolbarRight,
} from '@pascal-app/editor'
import type { AnyNodeId } from '@pascal-app/core'

const SIDEBAR_TABS: (SidebarTab & { component: React.ComponentType })[] = [
  {
    id: 'site',
    label: 'Scene',
    component: () => null, // Built-in SitePanel handles this
  },
]

const PROJECT_ID = 'local-editor'

async function handleLocalUpload(
  _projectId: string,
  levelId: string,
  file: File,
  type: 'scan' | 'guide',
) {
  const { startUpload, setResult, setError } = useUploadStore.getState()
  startUpload(levelId, type, file.name)

  try {
    const url = await saveAsset(file)

    if (type === 'scan') {
      const node = ScanNode.parse({
        id: generateId('scan'),
        type: 'scan',
        url,
        parentId: levelId,
      })
      useScene.getState().createNode(node, levelId as AnyNodeId)
    } else {
      const node = GuideNode.parse({
        id: generateId('guide'),
        type: 'guide',
        url,
        parentId: levelId,
      })
      useScene.getState().createNode(node, levelId as AnyNodeId)
    }

    setResult(levelId, url)
  } catch {
    setError(levelId, 'Failed to load file.')
  }
}

export default function Home() {
  return (
    <div className="h-screen w-screen">
      <Editor
        layoutVersion="v2"
        projectId={PROJECT_ID}
        sitePanelProps={{ projectId: PROJECT_ID, onUploadAsset: handleLocalUpload }}
        sidebarTabs={SIDEBAR_TABS}
        viewerToolbarLeft={<ViewerToolbarLeft />}
        viewerToolbarRight={<ViewerToolbarRight />}
      />
    </div>
  )
}
