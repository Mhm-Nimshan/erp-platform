import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist', 'src/generated'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      // Raw SQL must go through tagged templates (parameterized); the Unsafe variants are banned.
      'no-restricted-syntax': [
        'error',
        { selector: "CallExpression[callee.property.name=/^\$(query|execute)RawUnsafe$/]", message: 'Use tagged template raw queries only.' },
      ],
    },
  },
);
