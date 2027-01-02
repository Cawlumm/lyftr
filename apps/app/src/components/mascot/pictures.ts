import type { ImageSourcePropType } from 'react-native'
import { BRAND_IMAGES, type MascotPose } from '../ui/brand'
import { MASCOT_ART } from './art.generated'
import { dress, type GearId } from './gear'
import { MASCOT_GEAR } from './gear.generated'

export const nameOf = (pose: MascotPose) => pose.slice('mascot'.length).toLowerCase()
export const baseOf = (pose: MascotPose): ImageSourcePropType => MASCOT_ART.bases[nameOf(pose)] ?? BRAND_IMAGES[pose]
/** The pictures over his own in a pose; none when one of the things is not drawn for it. */
export const gearOver = (pose: MascotPose, worn: readonly GearId[]): number[] => dress(MASCOT_GEAR.poses[nameOf(pose)], worn, MASCOT_GEAR.order) ?? []
export const drawnOn = (pose: MascotPose, gear: GearId): boolean => MASCOT_GEAR.poses[nameOf(pose)]?.[gear] !== undefined

/** Everything he is drawn from as he stands in a pose, to have it in ahead of time. */
export const picturesOf = (pose: MascotPose, worn: readonly GearId[]): ImageSourcePropType[] => [baseOf(pose), ...gearOver(pose, worn)]
