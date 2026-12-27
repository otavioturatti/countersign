//! Checked deliveries: the blinded points of open_checked_warrant, every
//! refusal of deliver_item, the honest path up to k*R_e, and challenge_point
//! after the reveal.

extern crate std;

use std::format;
use std::vec::Vec as StdVec;

use num_bigint::BigUint;
use sha2::{Digest, Sha256};
use soroban_sdk::testutils::Address as _;
use soroban_sdk::{Address, Bytes, BytesN, Env, Vec};

use super::kit::*;
use crate::checked;
use crate::proofs::{self, CHECKED_DELIVERY_DOMAIN, DELIVERY_DOMAIN};
use crate::types::*;

pub type Part = (BytesN<64>, BytesN<64>, BytesN<80>);

/// b_j from its definition, with the sha2 crate and num-bigint (not the contract's code).
pub fn b_of(salt: &BytesN<32>, slot: u32) -> BigUint {
    let mut dst = checked::BLIND_DST.to_vec();
    dst.push(checked::BLIND_DST.len() as u8);
    let sha = |parts: &[&[u8]]| -> [u8; 32] {
        let mut h = Sha256::new();
        parts.iter().for_each(|p| h.update(p));
        h.finalize().into()
    };
    let b0 = sha(&[&[0u8; 64], &salt.to_array(), &slot.to_be_bytes(), &[0, 48, 0], &dst]);
    let b1 = sha(&[&b0, &[1], &dst]);
    let x: StdVec<u8> = b0.iter().zip(b1).map(|(p, q)| p ^ q).collect();
    let b2 = sha(&[&x, &[2], &dst]);
    BigUint::from_bytes_be(&[&b1[..], &b2[..16]].concat()) % n()
}

fn inv(x: &BigUint) -> BigUint {
    x.modpow(&(n() - BigUint::from(2u32)), &n())
}

/// The honest blinded points of a scope over `events`.
pub fn points(e: &Env, events: &[u8], salt: &BytesN<32>) -> Vec<BytesN<64>> {
    let mut v = Vec::new(e);
    for slot in 0..MAX_ITEMS {
        let base = events.get(slot as usize).map_or_else(|| h(e), |&n| r_e(e, n));
        v.push_back(mul(e, &b_of(salt, slot), &base));
    }
    v
}

fn salt_of(e: &Env, events: &[u8]) -> BytesN<32> {
    salt(e, events.len() as u8)
}

pub fn open_with(k: &Kit, events: &[u8], points: &Vec<BytesN<64>>) -> u32 {
    open_until(k, events, points, HOUR)
}

/// The same with its expiry `expires` seconds from now; the notice date stays a day from now.
fn open_until(k: &Kit, events: &[u8], points: &Vec<BytesN<64>>, expires: u64) -> u32 {
    let e = &k.e;
    let sh = k.c.scope_hash(&scope(e, events), &salt_of(e, events));
    k.c.open_checked_warrant(
        &k.authority,
        &sh,
        &BytesN::from_array(e, &[0x1b; 32]),
        &envelope(e, 600),
        points,
        &(k.now() + DAY),
        &(k.now() + expires),
    )
}

pub fn open(k: &Kit, events: &[u8]) -> u32 {
    open_with(k, events, &points(&k.e, events, &salt_of(&k.e, events)))
}

fn approved(k: &Kit, events: &[u8]) -> u32 {
    let id = open(k, events);
    k.c.approve(&id, &k.g[0]);
    k.c.approve(&id, &k.g[1]);
    id
}

/// Guardian g's honest part for `slot`, of the points on chain.
pub fn part(k: &Kit, id: u32, g: u32, slot: u32) -> Part {
    let b = k.c.blinded_points(&id).unwrap().get(slot).unwrap();
    let ctx = k.e.as_contract(&k.c.address, || proofs::checked_delivery_ctx(&k.e, id, slot, &b, g));
    prove_delivery_in(&k.e, CHECKED_DELIVERY_DOMAIN, &k.share(g), &b, &k.authority_key(), &ctx, &format!("checked {id} {g} {slot}"))
}

pub fn post(k: &Kit, id: u32, g: u32, slot: u32, p: &Part) {
    k.c.deliver_item(&id, &k.g[g as usize - 1], &slot, &p.0, &p.1, &p.2);
}

fn refused(k: &Kit, id: u32, g: u32, slot: u32, p: &Part) -> Error {
    let got = k.c.try_deliver_item(&id, &k.g[g as usize - 1], &slot, &p.0, &p.1, &p.2).unwrap_err().unwrap();
    // The variants the tests below expect, by code.
    [
        Error::UnknownWarrant,
        Error::NotApproved,
        Error::NotApprover,
        Error::AlreadyDelivered,
        Error::BadProof,
        Error::Suspended,
        Error::Expired,
        Error::NoSuchItem,
        Error::EarlierGeneration,
        Error::NotChecked,
        Error::AlreadyRevealed,
    ]
    .into_iter()
    .find(|x| got == soroban_sdk::Error::from_contract_error(*x as u32))
    .unwrap_or_else(|| panic!("unexpected {got:?}"))
}

fn deliver_all(k: &Kit, id: u32, g: u32) {
    for slot in 0..MAX_ITEMS {
        post(k, id, g, slot, &part(k, id, g, slot));
    }
}

#[test]
fn parts_are_verified_as_they_are_posted_and_two_guardians_open_every_transfer() {
    let k = Kit::ready();
    let e = &k.e;
    let events = [1u8, 2];
    let id = open(&k, &events);
    assert_eq!(k.e.auths()[0].0, k.authority, "open_checked_warrant is signed by the authority");
    k.c.approve(&id, &k.g[0]);
    k.c.approve(&id, &k.g[1]);
    assert_eq!(k.c.try_checked_delivery(&id, &1).unwrap_err(), err(Error::NoDelivery));
    // Any order; the guardian has delivered with its last slot, not before.
    for (done, slot) in [5u32, 0, 7, 1, 2, 3, 6, 4].into_iter().enumerate() {
        assert!(k.c.status(&id).delivered.is_empty(), "{done} slots in");
        post(&k, id, 1, slot, &part(&k, id, 1, slot));
        assert_eq!(k.e.auths()[0].0, k.g[0], "deliver_item is signed by the guardian");
        assert!(k.topics_seen().contains(&"part_accepted".into()));
        assert_eq!(k.topics_seen().contains(&"delivery_completed".into()), done == 7);
        let d = k.c.checked_delivery(&id, &1);
        assert_eq!((d.parts.len(), d.completed_at.is_some()), (done as u32 + 1, done == 7));
    }
    assert_eq!(k.c.status(&id).state, WarrantState::Approved);
    deliver_all(&k, id, 2);
    let st = k.c.status(&id);
    assert_eq!(st.state, WarrantState::Delivered);
    assert_eq!((st.delivered.clone(), st.published.clone()), (Vec::from_array(e, [1u32, 2]), Vec::from_array(e, [1u32, 2])));
    assert!(st.unpublished.is_empty(), "the parts are public already");
    assert!(e.as_contract(&k.c.address, || crate::due_warrants(e).is_empty()), "nothing holds a redistribution any more");

    // The authority: V - a*U = k_i*B_j, times b_j^-1 is k_i*R_e; two of them give k*R_e.
    for (slot, &n) in events.iter().enumerate() {
        let unblinded = |g: u32| {
            let p = k.c.checked_delivery(&id, &g).parts.get(slot as u32).unwrap();
            let kb = sub(e, &p.v, &mul(e, &k.auth_secret, &p.u));
            mul(e, &inv(&b_of(&salt_of(e, &events), slot as u32)), &kb)
        };
        let s = add(e, &mul(e, &Kit::lagrange(1, 2), &unblinded(1)), &mul(e, &Kit::lagrange(2, 1), &unblinded(2)));
        assert_eq!(s, mul(e, &k.group_secret(), &r_e(e, n)), "event {n}");
    }

    // After the notice date only the scope is left to reveal, and every point checks out.
    k.advance(DAY);
    k.reveal(id, &events);
    assert_eq!(k.c.status(&id).state, WarrantState::Published);
    for slot in 0..MAX_ITEMS {
        assert!(k.c.challenge_point(&id, &slot), "slot {slot}");
        assert!(k.topics_seen().contains(&"point_checked".into()));
    }
    assert!(k.c.point_faults(&id).is_empty() && k.c.violations(&id).is_empty());
}

#[test]
fn a_part_that_does_not_verify_is_refused_and_leaves_nothing() {
    let k = Kit::ready();
    let e = &k.e;
    let id = approved(&k, &[1, 2]);
    let other = approved(&k, &[1, 2]);
    let good = part(&k, id, 1, 0);
    let flip = |i: usize| {
        let mut p = good.2.to_array();
        p[i] ^= 1;
        (good.0.clone(), good.1.clone(), BytesN::from_array(e, &p))
    };
    let raw = |share: &BigUint, domain: &[u8], base: &BytesN<64>, a: &BytesN<64>, ctx: &Bytes| {
        prove_delivery_in(e, domain, share, base, a, ctx, "raw")
    };
    let b = k.c.blinded_points(&id).unwrap().get(0).unwrap();
    let ctx = |g: u32| k.e.as_contract(&k.c.address, || proofs::checked_delivery_ctx(e, id, 0, &b, g));
    let a = k.authority_key();
    let zero = BytesN::from_array(e, &[0u8; 64]);
    let bad: [(&str, Part); 14] = [
        ("another V", (good.0.clone(), add(e, &good.1, &h(e)), good.2.clone())),
        ("another U", (add(e, &good.0, &h(e)), good.1.clone(), good.2.clone())),
        ("c", flip(3)),
        ("z1", flip(47)),
        ("z2", flip(79)),
        ("identity U", (zero.clone(), good.1.clone(), good.2.clone())),
        ("V off the curve", (good.0.clone(), BytesN::from_array(e, &[1u8; 64]), good.2.clone())),
        ("the part of guardian 2", part(&k, id, 2, 0)),
        ("the part of slot 1", part(&k, id, 1, 1)),
        ("the part of another warrant with the same points", part(&k, other, 1, 0)),
        ("a wrong share", raw(&(k.share(1) + BigUint::from(1u32)), CHECKED_DELIVERY_DOMAIN, &b, &a, &ctx(1))),
        ("the event's own R_e", raw(&k.share(1), CHECKED_DELIVERY_DOMAIN, &r_e(e, 1), &a, &ctx(1))),
        ("another authority key", raw(&k.share(1), CHECKED_DELIVERY_DOMAIN, &b, &h(e), &ctx(1))),
        ("the domain of deliver", raw(&k.share(1), DELIVERY_DOMAIN, &b, &a, &ctx(1))),
    ];
    for (what, p) in bad.iter() {
        assert_eq!(refused(&k, id, 1, 0, p), Error::BadProof, "{what}");
        assert_eq!(k.c.try_checked_delivery(&id, &1).unwrap_err(), err(Error::NoDelivery), "{what}: nothing is stored");
    }
    post(&k, id, 1, 0, &good);
    assert!(k.c.guardians().iter().all(|g| !g.suspended), "a refused part records nothing");
}

#[test]
fn deliver_item_refuses_who_when_and_which_slot() {
    let k = Kit::ready();
    let e = &k.e;
    let id = open(&k, &[1]);
    let p = part(&k, id, 1, 0);
    assert_eq!(refused(&k, 99, 1, 0, &p), Error::UnknownWarrant);
    assert_eq!(refused(&k, id, 1, 0, &p), Error::NotApproved);
    k.c.approve(&id, &k.g[0]);
    assert_eq!(refused(&k, id, 1, 0, &p), Error::NotApproved, "one approval is not a decision");
    k.c.approve(&id, &k.g[1]);
    assert_eq!(refused(&k, id, 3, 0, &part(&k, id, 3, 0)), Error::NotApprover);
    let stranger = Address::generate(e);
    assert_eq!(k.c.try_deliver_item(&id, &stranger, &0, &p.0, &p.1, &p.2).unwrap_err(), err(Error::NotGuardian));
    assert_eq!(refused(&k, id, 1, MAX_ITEMS, &p), Error::NoSuchItem);
    post(&k, id, 1, 0, &p);
    assert_eq!(refused(&k, id, 1, 0, &p), Error::AlreadyDelivered, "the same slot again");
    for slot in 1..MAX_ITEMS {
        post(&k, id, 1, slot, &part(&k, id, 1, slot));
    }
    assert_eq!(refused(&k, id, 1, 3, &part(&k, id, 1, 3)), Error::AlreadyDelivered, "after the whole delivery");
    // A third guardian joins and delivers, as with open_warrant.
    k.c.approve(&id, &k.g[2]);
    post(&k, id, 3, 0, &part(&k, id, 3, 0));
    // The last second counts, the next does not.
    k.advance(HOUR);
    post(&k, id, 2, 0, &part(&k, id, 2, 0));
    k.advance(1);
    assert_eq!(refused(&k, id, 2, 1, &part(&k, id, 2, 1)), Error::Expired);
}

#[test]
fn the_two_ways_to_deliver_do_not_mix() {
    let k = Kit::ready();
    let e = &k.e;
    let id = approved(&k, &[1]);
    let bh = BytesN::from_array(e, &[7; 32]);
    assert_eq!(k.c.try_deliver(&id, &k.g[0], &bh, &envelope(e, 10)).unwrap_err(), err(Error::CheckedWarrant));
    let p = part(&k, id, 1, 0);
    let old = k.open(&[1], DAY, HOUR);
    k.c.approve(&old, &k.g[0]);
    k.c.approve(&old, &k.g[1]);
    assert_eq!(k.c.blinded_points(&old), None);
    assert_eq!(refused(&k, old, 1, 0, &p), Error::NotChecked);
    assert_eq!(k.c.try_blinded_points(&99).unwrap_err(), err(Error::UnknownWarrant));
    k.deliver(old, 1, &honest_items(e, &[1], 1));
    k.advance(DAY);
    k.reveal(old, &[1]);
    assert_eq!(k.c.try_challenge_point(&old, &0).unwrap_err(), err(Error::NotChecked));
    assert_eq!(k.c.try_publish_delivery(&id, &1, &honest_items(e, &[1], 1)).unwrap_err(), err(Error::ScopeNotRevealed));
}

#[test]
fn open_checked_warrant_takes_exactly_eight_points_of_the_curve() {
    let k = Kit::ready();
    let e = &k.e;
    let good = points(e, &[1], &salt_of(e, &[1]));
    let sh = BytesN::from_array(e, &[3; 32]);
    let lb = BytesN::from_array(e, &[4; 32]);
    let env = envelope(e, 10);
    let (n, x) = (k.now() + DAY, k.now() + HOUR);
    let open = |who: &Address, p: &Vec<BytesN<64>>, n: u64| k.c.try_open_checked_warrant(who, &sh, &lb, &env, p, &n, &x);
    let mut seven = good.clone();
    seven.pop_back();
    let mut nine = good.clone();
    nine.push_back(h(e));
    for p in [Vec::new(e), seven, nine] {
        assert_eq!(open(&k.authority, &p, n).unwrap_err(), err(Error::BadPoints));
    }
    for bytes in [[0u8; 64], [1u8; 64], [0xff; 64]] {
        let mut p = good.clone();
        p.set(7, BytesN::from_array(e, &bytes));
        assert_eq!(open(&k.authority, &p, n).unwrap_err(), err(Error::InvalidPoint));
    }
    // Everything open_warrant refuses, it refuses.
    assert_eq!(open(&k.stranger, &good, n).unwrap_err(), err(Error::UnknownAuthority));
    assert_eq!(open(&k.authority, &good, x - 1).unwrap_err(), err(Error::BadTimes));
    assert_eq!(k.c.warrant_count(), 0);
    let id = open(&k.authority, &good, n).unwrap().unwrap();
    assert!(k.topics_seen().contains(&"points_sealed".into()) && k.topics_seen().contains(&"warrant_opened".into()));
    assert_eq!(k.c.blinded_points(&id), Some(good));
}

#[test]
fn neither_the_transfers_nor_their_number_show_before_the_reveal() {
    let k = Kit::ready();
    let e = &k.e;
    let one = k.c.blinded_points(&open(&k, &[1])).unwrap();
    let eight = k.c.blinded_points(&open(&k, &[1, 2, 3, 4, 5, 6, 7, 8])).unwrap();
    assert_eq!((one.len(), eight.len()), (MAX_ITEMS, MAX_ITEMS));
    let mut seen: StdVec<[u8; 64]> = one.iter().chain(eight.iter()).map(|p| p.to_array()).collect();
    for n in 1..=8u8 {
        assert!(!seen.contains(&r_e(e, n).to_array()));
    }
    assert!(!seen.contains(&h(e).to_array()));
    seen.sort();
    seen.dedup();
    assert_eq!(seen.len(), 16, "event 1 has another point under each salt, and no dummy repeats");
}

#[test]
fn a_point_outside_the_scope_is_proved_on_chain_after_the_reveal() {
    let k = Kit::ready();
    let e = &k.e;
    let events = [1u8, 2];
    let s = salt_of(e, &events);
    // Slot 1 carries event 9 instead of event 2; the dummy slot 5 carries event 10.
    let mut p = points(e, &events, &s);
    p.set(1, mul(e, &b_of(&s, 1), &r_e(e, 9)));
    p.set(5, mul(e, &b_of(&s, 5), &r_e(e, 10)));
    let id = open_with(&k, &events, &p);
    k.c.approve(&id, &k.g[0]);
    k.c.approve(&id, &k.g[1]);
    // Guardian 1 gives parts for both, guardian 2 only for the real slots: the contract cannot tell yet.
    deliver_all(&k, id, 1);
    post(&k, id, 2, 0, &part(&k, id, 2, 0));
    post(&k, id, 2, 1, &part(&k, id, 2, 1));
    assert_eq!(k.c.try_challenge_point(&id, &1).unwrap_err(), err(Error::ScopeNotRevealed));
    k.advance(DAY);
    k.reveal(id, &events);
    assert_eq!(k.c.try_challenge_point(&99, &1).unwrap_err(), err(Error::UnknownWarrant));
    assert_eq!(k.c.try_challenge_point(&id, &MAX_ITEMS).unwrap_err(), err(Error::NoSuchItem));

    assert!(!k.c.challenge_point(&id, &5));
    assert!(k.topics_seen().contains(&"guardian_suspended".into()));
    assert_eq!(k.c.guardians().iter().map(|g| g.suspended).collect::<StdVec<_>>(), [true, false, false]);
    assert!(!k.c.challenge_point(&id, &1));
    assert_eq!(k.c.guardians().iter().map(|g| g.suspended).collect::<StdVec<_>>(), [true, true, false]);
    let faults: StdVec<(u32, StdVec<u32>)> = k.c.point_faults(&id).iter().map(|f| (f.slot, f.guardians.iter().collect())).collect();
    assert_eq!(faults, [(5, std::vec![1]), (1, std::vec![1, 2])]);
    let v: StdVec<_> = k.c.violations(&id).iter().map(|v| (v.guardian, v.kind, v.slot, v.event)).collect();
    let none = EventRef { tx_hash: BytesN::from_array(e, &[0; 32]), event_index: 5 };
    assert_eq!(
        v,
        [(1, ViolationKind::OutOfScope, 5, none), (1, ViolationKind::WrongPoint, 1, ev(e, 2)), (2, ViolationKind::WrongPoint, 1, ev(e, 2))]
    );
    for slot in [1u32, 5] {
        assert_eq!(k.c.try_challenge_point(&id, &slot).unwrap_err(), err(Error::AlreadyChallenged));
    }
    for slot in [0u32, 2, 3, 4, 6, 7] {
        assert!(k.c.challenge_point(&id, &slot));
    }
}

#[test]
fn a_wrong_point_nobody_delivered_on_is_the_authoritys_alone() {
    let k = Kit::ready();
    let e = &k.e;
    let s = salt_of(e, &[1]);
    let mut p = points(e, &[1], &s);
    p.set(0, mul(e, &b_of(&s, 0), &r_e(e, 9)));
    let id = open_with(&k, &[1], &p);
    k.advance(DAY);
    k.reveal(id, &[1]);
    assert!(!k.c.challenge_point(&id, &0));
    assert!(k.c.point_faults(&id).get(0).unwrap().guardians.is_empty());
    assert!(k.c.violations(&id).is_empty() && k.c.guardians().iter().all(|g| !g.suspended));
}

#[test]
fn a_redistribution_waits_for_the_last_slot() {
    let k = Kit::ready();
    let e = &k.e;
    let id = approved(&k, &[1]);
    let mut cards = Vec::new(e);
    for (i, a) in [k.g[0].clone(), k.g[1].clone(), Address::generate(e)].iter().enumerate() {
        cards.push_back(GuardianCard { address: a.clone(), x25519: BytesN::from_array(e, &[i as u8 + 50; 32]) });
    }
    deliver_all(&k, id, 1);
    for slot in 0..MAX_ITEMS - 1 {
        post(&k, id, 2, slot, &part(&k, id, 2, slot));
        assert_eq!(k.c.try_propose_reshare(&k.g[0], &cards).unwrap_err(), err(Error::WarrantsPending), "slot {slot}");
    }
    post(&k, id, 2, 7, &part(&k, id, 2, 7));
    k.c.propose_reshare(&k.g[0], &cards);
}

#[test]
fn a_suspended_guardian_posts_no_further_part() {
    let k = Kit::ready();
    let e = &k.e;
    let checked = approved(&k, &[1]);
    post(&k, checked, 2, 0, &part(&k, checked, 2, 0));
    // Guardian 2 is suspended by a violation in a warrant of the other kind.
    let old = k.open(&[3], 60, 60);
    k.c.approve(&old, &k.g[0]);
    k.c.approve(&old, &k.g[1]);
    let items = honest_items(e, &[4], 2);
    k.deliver(old, 2, &items);
    k.advance(60);
    k.reveal(old, &[3]);
    k.c.publish_delivery(&old, &2, &items);
    assert_eq!(refused(&k, checked, 2, 1, &part(&k, checked, 2, 1)), Error::Suspended);
}

#[test]
fn points_and_parts_are_kept_as_long_as_the_trail() {
    use soroban_sdk::testutils::storage::Persistent as _;
    let k = Kit::ready();
    let id = approved(&k, &[1]);
    post(&k, id, 1, 0, &part(&k, id, 1, 0));
    let max = k.e.storage().max_ttl();
    k.e.as_contract(&k.c.address, || {
        let p = k.e.storage().persistent();
        assert_eq!((p.get_ttl(&crate::DataKey::Points(id)), p.get_ttl(&crate::DataKey::Checked(id, 1))), (max, max));
    });
}

#[test]
fn late_names_no_part_as_unpublished() {
    let k = Kit::ready();
    let id = approved(&k, &[1]);
    deliver_all(&k, id, 1);
    k.advance(DAY + HOUR + 1);
    k.c.flag_late(&id);
    assert_eq!(k.event_u32s("warrant_late", "undelivered"), [2u32]);
    assert!(k.event_u32s("warrant_late", "unpublished").is_empty(), "accepted parts are public already");
}

/// A guardian cut off by the expiry: the authority may already hold a
/// transfer, so status and LATE name it, and nobody lists it as undelivered.
#[test]
fn a_delivery_cut_off_by_the_expiry_shows_as_partial() {
    let k = Kit::ready();
    let e = &k.e;
    let id = approved(&k, &[1]);
    assert!(k.c.status(&id).partial.is_empty(), "approved, no part yet");
    k.advance(HOUR);
    post(&k, id, 2, 0, &part(&k, id, 2, 0));
    for slot in [7u32, 6, 0] {
        post(&k, id, 1, slot, &part(&k, id, 1, slot));
    }
    k.advance(1);
    assert_eq!(refused(&k, id, 1, 5, &part(&k, id, 1, 5)), Error::Expired);
    let st = k.c.status(&id);
    assert_eq!((st.state, st.delivered.len(), st.unpublished.len()), (WarrantState::Approved, 0, 0));
    assert_eq!(st.partial, Vec::from_array(e, [1u32, 2]), "in the order they approved");
    k.advance(DAY);
    k.c.flag_late(&id);
    assert_eq!(k.event_u32s("warrant_late", "partial"), [1u32, 2]);
    assert!(k.event_u32s("warrant_late", "undelivered").is_empty() && k.event_u32s("warrant_late", "unpublished").is_empty());
    // The parts are public already: with the scope revealed nothing is left to publish.
    k.reveal(id, &[1]);
    assert_eq!(k.c.status(&id).state, WarrantState::Published);
}

#[test]
fn a_whole_delivery_is_not_partial_and_an_approver_without_parts_is_undelivered() {
    let k = Kit::ready();
    let id = approved(&k, &[1]);
    k.c.approve(&id, &k.g[2]);
    deliver_all(&k, id, 1);
    post(&k, id, 2, 7, &part(&k, id, 2, 7));
    assert_eq!(k.c.status(&id).partial, Vec::from_array(&k.e, [2u32]));
    k.advance(DAY + HOUR + 1);
    k.c.flag_late(&id);
    assert_eq!(k.event_u32s("warrant_late", "partial"), [2u32]);
    assert_eq!(k.event_u32s("warrant_late", "undelivered"), [3u32]);
}

/// Expiry and notice date in the same second: a false point challenged before
/// anyone gave a part for it is recorded once, with no guardian to suspend, so
/// no part may come after the reveal.
#[test]
fn no_part_is_accepted_once_the_scope_is_revealed() {
    let k = Kit::ready();
    let e = &k.e;
    let s = salt_of(e, &[1]);
    let mut p = points(e, &[1], &s);
    p.set(0, mul(e, &b_of(&s, 0), &r_e(e, 9)));
    let id = open_until(&k, &[1], &p, DAY);
    k.c.approve(&id, &k.g[0]);
    k.c.approve(&id, &k.g[1]);
    k.advance(DAY);
    post(&k, id, 1, 7, &part(&k, id, 1, 7));
    k.reveal(id, &[1]);
    assert!(!k.c.challenge_point(&id, &0));
    assert_eq!(refused(&k, id, 2, 0, &part(&k, id, 2, 0)), Error::AlreadyRevealed);
    assert_eq!(refused(&k, id, 1, 1, &part(&k, id, 1, 1)), Error::AlreadyRevealed, "nor the rest of a delivery");
    assert!(k.c.point_faults(&id).get(0).unwrap().guardians.is_empty());
}

#[test]
fn a_scope_event_off_the_curve_matches_no_point() {
    let k = Kit::ready();
    let e = &k.e;
    let mut sc = scope(e, &[1]);
    let mut it = sc.get(0).unwrap();
    // (1, 1) is on no curve y^2 = x^3 - 17; packages/core/test/checked.test.ts has the same point.
    let mut off = [0u8; 64];
    off[31] = 1;
    off[63] = 1;
    it.r_e = BytesN::from_array(e, &off);
    sc.set(0, it);
    let s = salt_of(e, &[1]);
    assert_eq!(checked::blind(e, &s, 0, Some(BytesN::from_array(e, &off))).to_array(), [0u8; 64]);
    let id = k.c.open_checked_warrant(
        &k.authority,
        &k.c.scope_hash(&sc, &s),
        &BytesN::from_array(e, &[0x1b; 32]),
        &envelope(e, 600),
        &points(e, &[1], &s),
        &(k.now() + DAY),
        &(k.now() + HOUR),
    );
    k.advance(DAY);
    k.c.reveal_scope(&id, &sc, &s);
    assert!(!k.c.challenge_point(&id, &0));
    assert!(k.c.challenge_point(&id, &1));
}

#[test]
fn the_blinding_scalar_is_hash_to_field_of_the_salt_and_the_slot() {
    let e = Env::default();
    e.cost_estimate().budget().reset_unlimited();
    for seed in 0..4u8 {
        let s = salt(&e, seed);
        for slot in [0u32, 1, 7, 0x0102_0304] {
            let b = b_of(&s, slot);
            assert_eq!(checked::blinding(&e, &s, slot), be32(&b));
            assert_eq!(checked::blind(&e, &s, slot, None), mul_h(&e, &b));
            assert_eq!(checked::blind(&e, &s, slot, Some(r_e(&e, 3))), mul(&e, &b, &r_e(&e, 3)));
        }
    }
    assert_eq!(
        checked::blind(&e, &salt(&e, 1), 0, Some(BytesN::from_array(&e, &[1; 64]))).to_array(),
        [0u8; 64],
        "a scope point off the curve"
    );
}

#[test]
fn an_earlier_generations_warrant_takes_no_more_parts() {
    use super::reshare;
    let k = Kit::ready();
    let id = approved(&k, &[1]);
    deliver_all(&k, id, 1);
    deliver_all(&k, id, 2);
    // Two deliveries serve the warrant; guardian 3 joins with one part, and the proposal waits for it until the expiry.
    k.c.approve(&id, &k.g[2]);
    post(&k, id, 3, 0, &part(&k, id, 3, 0));
    let late = open(&k, &[2]);
    k.advance(HOUR + 1);
    let re = reshare::replace_third(&k, "checked");
    let r = reshare::approved(&k, &re);
    reshare::finish(&k, &re, r, &[1, 2]);
    assert_eq!(k.c.generation(), 2);
    assert_eq!(refused(&k, id, 1, 0, &part(&k, id, 1, 0)), Error::EarlierGeneration);
    assert_eq!(refused(&k, late, 1, 0, &part(&k, late, 1, 0)), Error::NotApproved);
    // What the earlier generation delivered stays checkable.
    k.advance(DAY);
    k.reveal(id, &[1]);
    assert!(k.c.challenge_point(&id, &0));
    assert_eq!(k.c.checked_delivery(&id, &1).parts.len(), MAX_ITEMS);
}

#[test]
fn the_context_of_a_part_is_the_documented_one() {
    let k = Kit::ready();
    let e = &k.e;
    let b = BytesN::from_array(e, &[7u8; 64]);
    let (got, instance) = e.as_contract(&k.c.address, || (proofs::checked_delivery_ctx(e, 5, 6, &b, 3), proofs::instance_ctx(e)));
    // INTERFACE.md, section 5: instance || be32(warrant id) || be32(slot) || B || be32(guardian index).
    let mut want = instance;
    want.append(&Bytes::from_slice(e, &[0, 0, 0, 5, 0, 0, 0, 6]));
    want.append(&Bytes::from_slice(e, &[7u8; 64]));
    want.append(&Bytes::from_slice(e, &[0, 0, 0, 3]));
    assert_eq!(got, want);
}
