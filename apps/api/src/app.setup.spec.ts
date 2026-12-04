import { toFieldIssue } from './app.setup.js';

describe('toFieldIssue', () => {
    it('joins property keys and path segments into a dotted path', () => {
        expect(toFieldIssue({ message: 'Too short.', path: ['password'] })).toEqual({
            path: 'password',
            message: 'Too short.',
        });
        expect(toFieldIssue({ message: 'x', path: [{ key: 'items' }, 0, 'name'] })).toEqual({
            path: 'items.0.name',
            message: 'x',
        });
    });

    it('gives a root-level issue an empty path', () => {
        expect(toFieldIssue({ message: 'Expected an object.' })).toEqual({ path: '', message: 'Expected an object.' });
    });
});
