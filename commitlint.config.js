export default {
    extends: ['@commitlint/config-conventional'],
    parserPreset: {
        parserOpts: {
            headerPattern: /^\[(\w+)\]\s+(.*)$/,
            headerCorrespondence: ['type', 'subject']
        }
    },
    rules: {
        'subject-case': [0]
    }
};
