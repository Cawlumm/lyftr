// What the moving preview shows: one workout as planned and with less time, and what somebody adds. Kept as plain data, so the page does not carry the rules and the exercise list;
// scenes.test.ts asks the real rules and fails when they would say something else.

/** An exercise in both languages, as the catalogue names it. */
export interface Named { en: string; es: string }
export interface SceneRow { name: Named; sets: number }
export interface Scene {
  minutes: number
  /** Null where the row's exercise is left out. */
  rows: (SceneRow | null)[]
  /** The exercise left out to save time. */
  left?: Named
}

const CURL: Named = { en: 'Barbell Curl', es: 'Curl de bíceps con barra' }
const BENCH: Named = { en: 'Barbell Bench Press', es: 'Press de banca con barra' }
const ROW: Named = { en: 'Bent Over Barbell Row', es: 'Remo inclinado con barra' }
const PRESS: Named = { en: 'Barbell Shoulder Press', es: 'Press de hombros con barra' }

export const SCENES: readonly [plan: Scene, time: Scene] = [
  { minutes: 40, rows: [{ name: BENCH, sets: 4 }, { name: ROW, sets: 4 }, { name: PRESS, sets: 3 }, { name: CURL, sets: 3 }] },
  { minutes: 28, rows: [{ name: BENCH, sets: 4 }, { name: ROW, sets: 2 }, { name: PRESS, sets: 2 }, null], left: CURL },
]

/** Three that are there and two more, each with its exercises, its sets or its calories. */
export const MORE: Record<'programs' | 'exercises' | 'scans', readonly (readonly [Named, number])[]> = {
  programs: [
    [{ en: 'Push day', es: 'Empuje' }, 5], [{ en: 'Pull day', es: 'Tirón' }, 5], [{ en: 'Leg day', es: 'Piernas' }, 6],
    [{ en: 'Full body', es: 'Cuerpo entero' }, 6], [{ en: 'Quick 20 minutes', es: '20 minutos rápidos' }, 4],
  ],
  exercises: [
    [{ en: 'Sandbag Carry', es: 'Caminata con saco' }, 4], [{ en: 'Garage Row', es: 'Remo en casa' }, 3], [{ en: 'Band Curl', es: 'Curl con banda' }, 3],
    [{ en: 'Backpack Squat', es: 'Sentadilla con mochila' }, 4], [{ en: 'Towel Pull-Up', es: 'Dominadas con toalla' }, 3],
  ],
  scans: [
    [{ en: 'Plain yogurt', es: 'Yogur natural' }, 95], [{ en: 'Oat flakes', es: 'Copos de avena' }, 190], [{ en: 'Peanut butter', es: 'Crema de cacahuate' }, 180],
    [{ en: 'Rye bread', es: 'Pan de centeno' }, 120], [{ en: 'Tuna in water', es: 'Atún en agua' }, 110],
  ],
}
