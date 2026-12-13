import * as route from './route'
import * as point from './point'
import * as plot from './plot'
import * as camera from './camera'
import * as track from './track'
import * as draft from './draft'
import * as shift from './shift'
import * as incident from './incident'
import * as gear from './gear'
import * as reading from './reading'
import * as species from './species'
import * as sign from './sign'
import * as nest from './nest'
import * as water from './water'
import * as hazard from './hazard'
import * as facility from './facility'
import * as permit from './permit'
import * as member from './member'
import * as summary from './summary'
import * as export from './export'

const DOMAINS = {
  route,
  point,
  plot,
  camera,
  track,
  draft,
  shift,
  incident,
  gear,
  reading,
  species,
  sign,
  nest,
  water,
  hazard,
  facility,
  permit,
  member,
  summary,
  export,
}

export function domainFor(key: string) {
  const domain = DOMAINS[key as keyof typeof DOMAINS]
  if (!domain) throw new Error(`没有登记名为 ${key} 的本地领域模块`)
  return domain
}
