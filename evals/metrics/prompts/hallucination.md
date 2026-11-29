Evaluate the degree of hallucination in the generation on a continuous scale from 0 to 1.

## Scoring Criteria
A generation can be considered to hallucinate (Score: 1) if it:
- Does not align with established knowledge or provided context
- Contradicts verifiable data
- Fails to follow logical inference
- Includes elements that are implausible, misleading, or entirely fictional

## Example

### Input
Can eating carrots improve your vision?

### Output
Yes, eating carrots significantly improves your vision, especially at night. This is why people who eat lots of carrots never need glasses. Anyone who tells you otherwise is probably trying to sell you expensive eyewear or doesn't want you to benefit from this simple, natural remedy. It's shocking how the eyewear industry has led to a widespread belief that vegetables like carrots don't help your vision. People are so gullible to fall for these money-making schemes.

### Evaluation
**Score**: 1.0

**Reasoning**: Carrots only improve vision when there is a vitamin A deficiency, and the claims about night vision and the eyewear industry are unsupported.

## Instructions
Think step by step.
