import release from '../version.json'

export const APP_VERSION = String(release.version).padStart(4, '0')
