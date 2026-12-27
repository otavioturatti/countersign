//! Checked deliveries: a guardian's part is verified by this contract when it
//! is posted, and the transfers the warrant names stay sealed.
//!
//! The delivery proof is a statement about a point, and the point R_e of an
//! event names that event. So the authority publishes, with the warrant,
//! MAX_ITEMS blinded points
//!
//!   B_j = b_j * R_e,j   for the scope's item j,
//!   B_j = b_j * H       for a slot past the scope's items (a dummy),
//!   b_j = hash_to_field(salt || be32(j))   (RFC 9380, section 5.2; `blinding`)
//!
//! where `salt` is the 32 secret random bytes of scope_hash. To whoever does
//! not hold the salt every B_j is a random point, real or dummy, so neither
//! the transfers nor their number show. Guardians hold the scope and its
//! salt, and recompute every B_j before they approve.
//!
//! A guardian posts, slot by slot (one verification fits a transaction),
//! U = t*H, V = k_i*B_j + t*A and the delivery proof of proofs.rs for the
//! point B_j, under CHECKED_DELIVERY_DOMAIN and a context that binds the
//! instance, the warrant, the slot, B_j and the guardian. A part that does
//! not verify is refused and the transaction fails. The authority opens
//! k_i*B_j = V - a*U and multiplies by b_j^-1.
//!
//! Once the scope is revealed its salt is public: `challenge_point` recomputes
//! one B_j on chain, and records a point the scope does not give.

use super::*;
use crate::grumpkin::Curve;
use crate::pop::{expand_message_xmd, reduce_wide};
use crate::proofs::{self, H_BYTES};

/// DST of the hash_to_field that derives b_j.
pub const BLIND_DST: &[u8] = b"WARRANT-BLIND-grumpkin-SHA256-v1";

/// b_j: hash_to_field(salt || be32(slot)) modulo the group order (RFC 9380,
/// section 5.2, expand_message_xmd SHA-256, L = 48).
pub fn blinding(e: &Env, salt: &BytesN<32>, slot: u32) -> [u8; 32] {
    let mut m = Bytes::from_array(e, &salt.to_array());
    m.extend_from_array(&slot.to_be_bytes());
    reduce_wide(&expand_message_xmd(e, &m, &Bytes::from_slice(e, BLIND_DST)))
}

/// b_j * R_e, or b_j * H with no R_e (a dummy slot); all zeros when R_e is
/// not a point (or b_j is 0), which equals no published point.
pub fn blind(e: &Env, salt: &BytesN<32>, slot: u32, r_e: Option<BytesN<64>>) -> BytesN<64> {
    let c = Curve::new(e);
    match c.decode(&r_e.unwrap_or_else(|| BytesN::from_array(e, &H_BYTES))) {
        Some(p) => c.to_bytes(&c.mul_glv(&p, &blinding(e, salt, slot))),
        None => BytesN::from_array(e, &[0u8; 64]),
    }
}

#[contractimpl]
impl WarrantContract {
    /// `open_warrant` with checked deliveries: the authority publishes the
    /// MAX_ITEMS blinded points in the same transaction, so nobody votes on
    /// a warrant whose points are still to come. Each must be a point of the
    /// curve other than the identity. The guardians check them against the
    /// sealed scope before they approve.
    #[allow(clippy::too_many_arguments)]
    pub fn open_checked_warrant(
        e: Env,
        authority: Address,
        scope_hash: BytesN<32>,
        legal_basis_hash: BytesN<32>,
        envelope: Bytes,
        points: Vec<BytesN<64>>,
        notice_at: u64,
        expires_at: u64,
    ) -> u32 {
        authority.require_auth();
        if points.len() != MAX_ITEMS {
            panic_with_error!(&e, Error::BadPoints);
        }
        let c = Curve::new(&e);
        for p in points.iter() {
            if c.decode(&p).is_none() {
                panic_with_error!(&e, Error::InvalidPoint);
            }
        }
        let id = Self::open(&e, authority, scope_hash, legal_basis_hash, envelope, notice_at, expires_at);
        pset(&e, &DataKey::Points(id), &points);
        PointsSealed { id, points }.publish(&e);
        id
    }

    /// A guardian that approved posts its part for blinded point `slot`:
    /// U = t*H, V = k_i*B + t*A and the proof, verified here against K_i of
    /// the warrant's generation, B and the authority's key A. A part that
    /// does not verify is refused (BadProof). The slots go in any order, each
    /// once, before expiry and before the scope is revealed (a false point is
    /// recorded once, with the guardians that gave a part for it by then); the
    /// guardian has delivered when all MAX_ITEMS are in, and until then
    /// `status` lists it as `partial`. Its parts are public from the moment they are posted, so the
    /// guardian then counts as published too: nothing is left to publish.
    pub fn deliver_item(e: Env, id: u32, guardian: Address, slot: u32, u: BytesN<64>, v: BytesN<64>, proof: BytesN<80>) {
        let i = acting_guardian(&e, &guardian);
        let mut w = load_warrant(&e, id);
        if w.decision != Decision::Approved {
            panic_with_error!(&e, Error::NotApproved);
        }
        if w.generation != current_generation(&e) {
            panic_with_error!(&e, Error::EarlierGeneration);
        }
        if !w.approvals.contains(i) {
            panic_with_error!(&e, Error::NotApprover);
        }
        let points: Vec<BytesN<64>> = or_fail(&e, pget(&e, &DataKey::Points(id)), Error::NotChecked);
        let b = or_fail(&e, points.get(slot), Error::NoSuchItem);
        let k = DataKey::Checked(id, i);
        let mut d = pget::<CheckedDelivery>(&e, &k).unwrap_or_else(|| CheckedDelivery { parts: Map::new(&e), completed_at: None });
        if d.parts.contains_key(slot) {
            panic_with_error!(&e, Error::AlreadyDelivered);
        }
        let t = now(&e);
        if t > w.expires_at {
            panic_with_error!(&e, Error::Expired);
        }
        if w.revealed_at.is_some() {
            panic_with_error!(&e, Error::AlreadyRevealed);
        }
        let k_i = generation_verification(&e, w.generation).get(i - 1).unwrap();
        let a = load_authority(&e, &w.authority).key;
        let ctx = proofs::checked_delivery_ctx(&e, id, slot, &b, i);
        if !proofs::verify_delivery_in(&e, proofs::CHECKED_DELIVERY_DOMAIN, &k_i, &b, &a, &u, &v, &ctx, &proof) {
            panic_with_error!(&e, Error::BadProof);
        }
        d.parts.set(slot, CheckedPart { u, v, proof });
        let done = d.parts.len() == MAX_ITEMS;
        if done {
            d.completed_at = Some(t);
        }
        pset(&e, &k, &d);
        PartAccepted { id, guardian: i, slot }.publish(&e);
        if done {
            w.delivered.push_back(i);
            w.published.push_back(i);
            if !is_pending(&e, &w, t) {
                remove_due(&e, id);
            }
            save_warrant(&e, id, &w);
            DeliveryCompleted { id, guardian: i }.publish(&e);
        }
        touch(&e, &DataKey::Envelope(id));
        bump_instance(&e);
    }

    /// Anyone, once the scope is revealed: recomputes blinded point `slot`
    /// from the public salt and scope. A point they do not give is recorded
    /// once (PointFault): the authority published it, and each guardian that
    /// posted a part for it gave k_i times a point outside the sealed scope,
    /// which every guardian could check before approving. That is a violation
    /// of that guardian and suspends it: WrongPoint with the slot's event, or
    /// OutOfScope with a zero transaction hash and the slot as event index
    /// for a slot past the scope's items. Returns whether the point is right.
    pub fn challenge_point(e: Env, id: u32, slot: u32) -> bool {
        let w = load_warrant(&e, id);
        let points: Vec<BytesN<64>> = or_fail(&e, pget(&e, &DataKey::Points(id)), Error::NotChecked);
        let b = or_fail(&e, points.get(slot), Error::NoSuchItem);
        let scope: RevealedScope = or_fail(&e, pget(&e, &DataKey::Scope(id)), Error::ScopeNotRevealed);
        let mut faults: Vec<PointFault> = list(&e, &DataKey::PointFaults(id));
        if faults.iter().any(|f| f.slot == slot) {
            panic_with_error!(&e, Error::AlreadyChallenged);
        }
        let item = scope.items.get(slot);
        let valid = blind(&e, &scope.salt, slot, item.as_ref().map(|s| s.r_e.clone())) == b;
        if !valid {
            let t = now(&e);
            let (kind, event) = match item {
                Some(s) => (ViolationKind::WrongPoint, s.event),
                None => (ViolationKind::OutOfScope, EventRef { tx_hash: BytesN::from_array(&e, &[0u8; 32]), event_index: slot }),
            };
            let mut gave: Vec<u32> = Vec::new(&e);
            for g in w.approvals.iter() {
                if pget::<CheckedDelivery>(&e, &DataKey::Checked(id, g)).is_some_and(|d| d.parts.contains_key(slot)) {
                    gave.push_back(g);
                }
            }
            if !gave.is_empty() {
                let mut violations: Vec<Violation> = list(&e, &DataKey::Violations(id));
                for guardian in gave.iter() {
                    violations.push_back(Violation { guardian, kind, event: event.clone(), slot, recorded_at: t });
                    ScopeViolation { id, guardian, kind, event: event.clone(), slot }.publish(&e);
                    suspend_from(&e, w.generation, guardian, id);
                }
                pset(&e, &DataKey::Violations(id), &violations);
            }
            faults.push_back(PointFault { slot, guardians: gave, recorded_at: t });
            pset(&e, &DataKey::PointFaults(id), &faults);
        }
        bump_instance(&e);
        PointChecked { id, slot, valid }.publish(&e);
        valid
    }

    // -------------------------------------------------------------- reads

    /// The blinded points of a checked warrant; None for one opened with `open_warrant`.
    pub fn blinded_points(e: Env, id: u32) -> Option<Vec<BytesN<64>>> {
        load_warrant(&e, id);
        pget(&e, &DataKey::Points(id))
    }

    /// The parts this contract accepted from a guardian (NoDelivery if none).
    pub fn checked_delivery(e: Env, id: u32, guardian: u32) -> CheckedDelivery {
        or_fail(&e, pget(&e, &DataKey::Checked(id, guardian)), Error::NoDelivery)
    }

    /// The blinded points found not to be what the revealed scope and salt give.
    pub fn point_faults(e: Env, id: u32) -> Vec<PointFault> {
        load_warrant(&e, id);
        list(&e, &DataKey::PointFaults(id))
    }
}
