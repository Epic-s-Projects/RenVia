import { initials } from '../data'
export default function Avatar({ name, size = 'md' }) { return <span className={'avatar ' + size}>{initials(name)}</span> }
