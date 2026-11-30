import { test } from 'node:test';
import assert from 'node:assert/strict';
import { orderAlumni, orderMembers } from './people-model.js';

const ROLES = ['Principal Investigator', 'Postdoctoral Fellow', 'Graduate Student', 'Undergraduate Researcher'];
const names = (people) => people.map((person) => person.name);
const member = (name, role) => ({ name, role });
const order = (members) => orderMembers(members, ROLES);

test('orders members by the position of their role in the list of roles', () => {
  const oneOfEach = ROLES.map((role, i) => member(`Person ${String.fromCharCode(90 - i)}`, role));

  assert.deepEqual(
    order(oneOfEach.toReversed()).map((m) => m.role),
    ROLES,
  );
});

test('follows the list of roles it is given, so reordering the roles reorders the page', () => {
  const members = [member('Ann Young', 'Graduate Student'), member('Zed Abel', 'Postdoctoral Fellow')];

  assert.deepEqual(names(orderMembers(members, ['Graduate Student', 'Postdoctoral Fellow'])), ['Ann Young', 'Zed Abel']);
  assert.deepEqual(names(orderMembers(members, ['Postdoctoral Fellow', 'Graduate Student'])), ['Zed Abel', 'Ann Young']);
});

test('orders members with the same role by last name, not first name', () => {
  assert.deepEqual(names(order([member('Ann Young', 'Postdoctoral Fellow'), member('Zed Abel', 'Postdoctoral Fellow')])), [
    'Zed Abel',
    'Ann Young',
  ]);
});

test('ignores a suffix such as ", Ph.D." when finding the last name', () => {
  assert.deepEqual(
    names(
      order([
        member('Ann Young, Ph.D.', 'Postdoctoral Fellow'),
        member('Zed Abel, Ph.D.', 'Postdoctoral Fellow'),
        member('Max Moe', 'Postdoctoral Fellow'),
      ]),
    ),
    ['Zed Abel, Ph.D.', 'Max Moe', 'Ann Young, Ph.D.'],
  );
});

test('gives each member the first letters of their first and last names as initials', () => {
  const initialsOf = (name) => order([member(name, 'Graduate Student')])[0].initials;

  assert.equal(initialsOf('Walter J. Chazin'), 'WC');
  assert.equal(initialsOf("Areetha D'Souza"), 'AD');
  assert.equal(initialsOf('Elwood Mullins, Ph.D.'), 'EM');
  assert.equal(initialsOf('Cher'), 'C');
});

test('keeps every other setting of a member', () => {
  const [walter] = order([{ ...member('Walter Chazin', 'Principal Investigator'), email: 'w@example.edu' }]);

  assert.equal(walter.email, 'w@example.edu');
});

test('orders alumni by last name, ignoring a bracketed nickname or former name', () => {
  assert.deepEqual(
    names(
      orderAlumni([
        { name: 'Lena Mäler' },
        { name: 'Kateryna Le Meur (Ogorodnik)' },
        { name: 'Yongseok (Sam) Cho' },
        { name: 'Georges Mer' },
        { name: 'Mikael Akke' },
      ]),
    ),
    ['Mikael Akke', 'Yongseok (Sam) Cho', 'Lena Mäler', 'Georges Mer', 'Kateryna Le Meur (Ogorodnik)'],
  );
});
