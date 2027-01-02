import { Platform } from 'react-native'
import { exerciseSteps, type Exercise } from '@lyftr/shared'

/** The only way a screen gets at an exercise's written steps. The catalogue's are not ours to ship in a
 *  store app: only the web shows them. On a phone they are left out, from a server of one's own too, and
 *  only our own lines (howToLines) stand there. What a person wrote for their own exercise is theirs. */
export const writtenSteps = (exercise: Exercise): string[] => (exercise.is_custom || Platform.OS === 'web' ? exerciseSteps(exercise) : [])
