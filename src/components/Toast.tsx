import { CheckCircle2, TriangleAlert } from 'lucide-react'
import { createContext, useCallback, useContext, useState, type ReactNode } from 'react'

type Push = (text: string, kind?: 'ok' | 'error') => void
const Ctx = createContext<Push>(() => {})
export const useToast = () => useContext(Ctx)

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<{ id: number; text: string; kind: string }[]>([])
  const push = useCallback<Push>((text, kind = 'ok') => {
    const id = Math.random()
    setItems((l) => [...l.slice(-3), { id, text, kind }])
    setTimeout(() => setItems((l) => l.filter((t) => t.id !== id)), kind === 'error' ? 7000 : 3500)
  }, [])
  return (
    <Ctx.Provider value={push}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {items.map((t) => <div key={t.id} className={`toast ${t.kind}`}>{t.kind === 'error' ? <TriangleAlert size={16} /> : <CheckCircle2 size={16} />}{t.text}</div>)}
      </div>
    </Ctx.Provider>
  )
}
