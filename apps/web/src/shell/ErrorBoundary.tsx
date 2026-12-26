import { Component, type ReactNode } from 'react'

/** Keeps one failing tool from blanking the whole site. Remount with a new `key` to reset. */
export class ErrorBoundary extends Component<{ children: ReactNode; what: string }, { error: Error | null }> {
  state = { error: null as Error | null }
  static getDerivedStateFromError(error: Error) { return { error } }
  render() {
    const { error } = this.state
    if (!error) return this.props.children
    const stale = /dynamically imported module|importing a module|Loading chunk/i.test(error.message)
    return (
      <div className="tool-crash" role="alert">
        <h2>{stale ? `${this.props.what} couldn’t load` : `${this.props.what} stopped working`}</h2>
        <p>{stale
          ? 'Check your connection, then reload. If the site was updated while this tab was open, reloading fetches the new version.'
          : 'Your original file is untouched. Try again, or reload the page if it keeps happening.'}</p>
        <div className="button-row">
          {!stale && <button type="button" className="button button-primary" onClick={() => this.setState({ error: null })}>Try again</button>}
          <button type="button" className={stale ? 'button button-primary' : 'button'} onClick={() => location.reload()}>Reload page</button>
        </div>
        {!stale && <details><summary>Error details</summary><code>{error.message}</code></details>}
      </div>
    )
  }
}
