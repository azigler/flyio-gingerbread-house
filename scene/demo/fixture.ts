import recordedAnswers from './answers.json' with { type: 'json' }
import type { Answer } from '../../rules/types.ts'

// Produced offline by generate-fixture.ts. The browser only draws the answers.
export const answers = recordedAnswers as Answer[]
