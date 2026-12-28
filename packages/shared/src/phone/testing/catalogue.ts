import '../marker'
import type { CatalogExercise } from '../context'

const entry = (n: number, name: string, name_es: string, more: Partial<CatalogExercise> = {}): CatalogExercise => ({
  n, id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`, slug: name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
  name, name_es, muscle_group: 'chest', secondary_muscles: [], equipment: 'barbell', category: 'strength',
  tracking_type: 'weight_reps', ...more,
})

/** A made-up list, small enough to read. */
export const catalogue: CatalogExercise[] = [
  entry(1, 'Barbell Bench Press', 'Press de banca con barra', { secondary_muscles: ['triceps'] }),
  entry(2, 'Dumbbell Shoulder Press', 'Press de hombros con mancuernas', { muscle_group: 'shoulders', equipment: 'dumbbell' }),
  entry(3, 'Sit-Up', 'Abdominales', { muscle_group: 'abdominals', equipment: 'body-only' }),
  entry(4, 'Romanian Deadlift', 'Peso muerto rumano', { muscle_group: 'hamstrings' }),
  entry(5, 'Barbell Curl', 'Curl con barra', { muscle_group: 'biceps' }),
  entry(6, 'Butterfly', 'Aperturas en máquina', { equipment: 'machine' }),
  entry(7, 'Extension', 'Extensión', { muscle_group: 'triceps', equipment: 'cable' }),
  entry(8, 'Old Lift', 'Viejo', { hidden: true }),
]
