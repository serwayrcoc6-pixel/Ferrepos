let pulling = false
let pullRun: Promise<unknown> | null = null

export function isPullingFromCloud(): boolean {
  return pulling
}

export function beginCloudPull(): void {
  pulling = true
}

export function endCloudPull(): void {
  pulling = false
}

export function currentPullRun(): Promise<unknown> | null {
  return pullRun
}

export function setPullRun(run: Promise<unknown> | null): void {
  pullRun = run
}
