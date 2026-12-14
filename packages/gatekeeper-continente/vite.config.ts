import { withTests } from '@gadgets/scripts/gatekeeper-configurator'

export default {
  ...withTests,
  run: {
    ...withTests.run,
    tasks: {
      ...withTests.run.tasks,
      'build:app': {
        command: 'node build-app.mjs',
        cache: {
          input: [{ auto: true }],
          output: ['src/generated/account-app.txt', 'src/generated/cart-configurator.txt'],
        },
      },
      build: {
        ...withTests.run.tasks.build,
        dependsOn: ['build:configurator', 'build:app'],
      },
    },
  },
}
