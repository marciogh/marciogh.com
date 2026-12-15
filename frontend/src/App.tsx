import { AssistantRuntimeProvider, useLocalRuntime } from '@assistant-ui/react'
import { chatAdapter } from './chat-api'
import { Interview } from './Interview'
import { Profile } from './Profile'

export function App() {
  const runtime = useLocalRuntime(chatAdapter)

  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <div className="flex h-dvh flex-col lg:grid lg:grid-cols-[21rem_1fr]">
        <Profile />
        <Interview />
      </div>
    </AssistantRuntimeProvider>
  )
}
