import { Component, type ErrorInfo, type ReactNode } from 'react'

interface Props {
  children: ReactNode
}

interface State {
  error: Error | null
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(error, info.componentStack)
  }

  private recover = () => {
    this.setState({ error: null })
    window.location.assign('/')
  }

  render() {
    if (!this.state.error) return this.props.children
    return (
      <div className="grid min-h-svh place-items-center px-6 text-center">
        <div className="glass max-w-lg rounded-3xl p-6">
          <p className="text-xs uppercase tracking-[0.28em] text-cyan-300">FerrePOS</p>
          <h1 className="mt-2 text-xl font-semibold">No se pudo mostrar esta pantalla</h1>
          <p className="mt-3 break-words text-sm text-orange-200">{this.state.error.message || 'Ocurrió un error inesperado.'}</p>
          <button type="button" onClick={this.recover} className="mt-5 rounded-2xl bg-cyan-400 px-4 py-3 text-sm font-semibold text-slate-950">
            Reintentar / Volver al inicio
          </button>
        </div>
      </div>
    )
  }
}
