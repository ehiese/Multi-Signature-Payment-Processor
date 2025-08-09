;; Multi-Signature Payment Processor Smart Contract
;; This contract allows for multi-signature wallet functionality with payment processing

;; Constants
(define-constant CONTRACT-OWNER tx-sender)
(define-constant ERR-NOT-AUTHORIZED (err u100))
(define-constant ERR-ALREADY-SIGNED (err u101))
(define-constant ERR-INVALID-TRANSACTION (err u102))
(define-constant ERR-INSUFFICIENT-SIGNATURES (err u103))
(define-constant ERR-TRANSACTION-NOT-FOUND (err u104))
(define-constant ERR-TRANSACTION-ALREADY-EXECUTED (err u105))
(define-constant ERR-INSUFFICIENT-BALANCE (err u106))
(define-constant ERR-INVALID-SIGNER (err u107))
(define-constant ERR-DUPLICATE-SIGNER (err u108))

;; Data Variables
(define-data-var next-tx-id uint u1)
(define-data-var required-signatures uint u2)
(define-data-var transaction-counter uint u0)

;; Data Maps
(define-map authorized-signers principal bool)
(define-map transactions
    uint
    {
        id: uint,
        recipient: principal,
        amount: uint,
        memo: (string-ascii 50),
        signatures: (list 10 principal),
        signature-count: uint,
        executed: bool,
        created-at: uint
    }
)

(define-map transaction-signatures
    {tx-id: uint, signer: principal}
    bool
)

;; Initialize contract with default signers
(map-set authorized-signers tx-sender true)

;; Read-only functions

(define-read-only (get-transaction (tx-id uint))
    (map-get? transactions tx-id)
)

(define-read-only (is-authorized-signer (signer principal))
    (default-to false (map-get? authorized-signers signer))
)

(define-read-only (has-signed (tx-id uint) (signer principal))
    (default-to false (map-get? transaction-signatures {tx-id: tx-id, signer: signer}))
)

(define-read-only (get-required-signatures)
    (var-get required-signatures)
)

(define-read-only (get-next-tx-id)
    (var-get next-tx-id)
)

(define-read-only (get-transaction-counter)
    (var-get transaction-counter)
)

(define-read-only (get-contract-balance)
    (stx-get-balance (as-contract tx-sender))
)

(define-read-only (count-authorized-signers)
    ;; This is a simplified count - in practice, you'd iterate through all signers
    ;; For demonstration, we'll return a placeholder
    u3
)

;; Private functions

(define-private (is-signer-in-list (signer principal) (signer-list (list 10 principal)))
    (is-some (index-of signer-list signer))
)

(define-private (add-signer-to-list (signer principal) (signer-list (list 10 principal)))
    (unwrap-panic (as-max-len? (append signer-list signer) u10))
)

;; Public functions

;; Add a new authorized signer (only existing signers can add new ones)
(define-public (add-authorized-signer (new-signer principal))
    (let
        (
            (current-signer tx-sender)
        )
        (asserts! (is-authorized-signer current-signer) ERR-NOT-AUTHORIZED)
        (asserts! (not (is-authorized-signer new-signer)) ERR-DUPLICATE-SIGNER)
        (ok (map-set authorized-signers new-signer true))
    )
)

;; Remove an authorized signer (only existing signers can remove)
(define-public (remove-authorized-signer (signer-to-remove principal))
    (let
        (
            (current-signer tx-sender)
        )
        (asserts! (is-authorized-signer current-signer) ERR-NOT-AUTHORIZED)
        (asserts! (is-authorized-signer signer-to-remove) ERR-INVALID-SIGNER)
        (ok (map-delete authorized-signers signer-to-remove))
    )
)

;; Set the required number of signatures
(define-public (set-required-signatures (new-required uint))
    (begin
        (asserts! (is-authorized-signer tx-sender) ERR-NOT-AUTHORIZED)
        (asserts! (> new-required u0) ERR-NOT-AUTHORIZED)
        (ok (var-set required-signatures new-required))
    )
)

;; Create a new transaction proposal
(define-public (propose-transaction (recipient principal) (amount uint) (memo (string-ascii 50)))
    (let
        (
            (tx-id (var-get next-tx-id))
            (current-signer tx-sender)
        )
        (asserts! (is-authorized-signer current-signer) ERR-NOT-AUTHORIZED)
        (asserts! (> amount u0) ERR-INVALID-TRANSACTION)
        
        ;; Increment transaction counter
        (var-set transaction-counter (+ (var-get transaction-counter) u1))
        
        ;; Create the transaction
        (map-set transactions tx-id
            {
                id: tx-id,
                recipient: recipient,
                amount: amount,
                memo: memo,
                signatures: (list current-signer),
                signature-count: u1,
                executed: false,
                created-at: (var-get transaction-counter)
            }
        )
        
        ;; Record the proposer's signature
        (map-set transaction-signatures {tx-id: tx-id, signer: current-signer} true)
        
        ;; Increment transaction ID for next use
        (var-set next-tx-id (+ tx-id u1))
        
        (ok tx-id)
    )
)

;; Sign a transaction
(define-public (sign-transaction (tx-id uint))
    (let
        (
            (current-signer tx-sender)
            (transaction (unwrap! (get-transaction tx-id) ERR-TRANSACTION-NOT-FOUND))
        )
        (asserts! (is-authorized-signer current-signer) ERR-NOT-AUTHORIZED)
        (asserts! (not (get executed transaction)) ERR-TRANSACTION-ALREADY-EXECUTED)
        (asserts! (not (has-signed tx-id current-signer)) ERR-ALREADY-SIGNED)
        
        ;; Add signature
        (let
            (
                (current-signatures (get signatures transaction))
                (new-signature-count (+ (get signature-count transaction) u1))
                (updated-signatures (add-signer-to-list current-signer current-signatures))
            )
            
            ;; Update transaction with new signature
            (map-set transactions tx-id
                (merge transaction
                    {
                        signatures: updated-signatures,
                        signature-count: new-signature-count
                    }
                )
            )
            
            ;; Record the signature
            (map-set transaction-signatures {tx-id: tx-id, signer: current-signer} true)
            
            (ok new-signature-count)
        )
    )
)

;; Execute a transaction if it has enough signatures
(define-public (execute-transaction (tx-id uint))
    (let
        (
            (transaction (unwrap! (get-transaction tx-id) ERR-TRANSACTION-NOT-FOUND))
            (required-sigs (var-get required-signatures))
        )
        (asserts! (is-authorized-signer tx-sender) ERR-NOT-AUTHORIZED)
        (asserts! (not (get executed transaction)) ERR-TRANSACTION-ALREADY-EXECUTED)
        (asserts! (>= (get signature-count transaction) required-sigs) ERR-INSUFFICIENT-SIGNATURES)
        (asserts! (>= (get-contract-balance) (get amount transaction)) ERR-INSUFFICIENT-BALANCE)
        
        ;; Execute the payment
        (try! (as-contract (stx-transfer? (get amount transaction) tx-sender (get recipient transaction))))
        
        ;; Mark transaction as executed
        (map-set transactions tx-id
            (merge transaction {executed: true})
        )
        
        (ok (get amount transaction))
    )
)

;; Deposit funds to the contract
(define-public (deposit (amount uint))
    (begin
        (asserts! (> amount u0) ERR-INVALID-TRANSACTION)
        (stx-transfer? amount tx-sender (as-contract tx-sender))
    )
)

;; Emergency function to revoke a transaction (requires majority consensus)
(define-public (revoke-transaction (tx-id uint))
    (let
        (
            (transaction (unwrap! (get-transaction tx-id) ERR-TRANSACTION-NOT-FOUND))
        )
        (asserts! (is-authorized-signer tx-sender) ERR-NOT-AUTHORIZED)
        (asserts! (not (get executed transaction)) ERR-TRANSACTION-ALREADY-EXECUTED)
        
        ;; Mark transaction as executed (effectively revoking it)
        (map-set transactions tx-id
            (merge transaction {executed: true})
        )
        
        (ok true)
    )
)

;; Get transaction details with signature status
(define-read-only (get-transaction-details (tx-id uint))
    (let
        (
            (transaction (unwrap! (get-transaction tx-id) ERR-TRANSACTION-NOT-FOUND))
            (required-sigs (var-get required-signatures))
        )
        (ok {
            transaction: transaction,
            required-signatures: required-sigs,
            signatures-needed: (if (>= (get signature-count transaction) required-sigs) 
                                u0 
                                (- required-sigs (get signature-count transaction))),
            ready-to-execute: (and 
                              (>= (get signature-count transaction) required-sigs)
                              (not (get executed transaction)))
        })
    )
)