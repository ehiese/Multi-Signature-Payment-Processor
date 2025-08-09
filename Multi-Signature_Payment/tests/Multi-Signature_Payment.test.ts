import { describe, it, expect, beforeEach } from 'vitest';
import { Clarinet, Tx, Chain, Account, types } from '@hirosystems/clarinet-sdk';

const CONTRACT_NAME = 'multi-signature-payment';

describe('Multi-Signature Payment Processor', () => {
  let deployer, signer1, signer2, recipient;
  
  beforeEach(() => {
    // Setup test accounts
    deployer = 'ST1PQHQKV0RJXZFY1DGX8MNSNYVE3VGZJSRTPGZGM';
    signer1 = 'ST1SJ3DTE5DN7X54YDH5D64R3BCB6A2AG2ZQ8YPD5';
    signer2 = 'ST2CY5V39NHDPWSXMW9QDT3HC3GD6Q6XX4CFRK9AG';
    recipient = 'ST2JHG361ZXG51QTKY2NQCVBPPRRE2KZB1HR05NNC';
  });

  describe('Contract Initialization', () => {
    it('should initialize with deployer as authorized signer', () => {
      const simnet = Clarinet.simnet();
      
      const result = simnet.callReadOnlyFn(
        CONTRACT_NAME,
        'is-authorized-signer',
        [types.principal(deployer)],
        deployer
      );
      
      expect(result.result).toBe('true');
    });

    it('should have default required signatures of 2', () => {
      const simnet = Clarinet.simnet();
      
      const result = simnet.callReadOnlyFn(
        CONTRACT_NAME,
        'get-required-signatures',
        [],
        deployer
      );
      
      expect(result.result).toBe('u2');
    });
  });

  describe('Signer Management', () => {
    it('should allow authorized signer to add new signer', () => {
      const simnet = Clarinet.simnet();
      
      const block = simnet.mineBlock([
        Tx.contractCall(
          CONTRACT_NAME,
          'add-authorized-signer',
          [types.principal(signer1)],
          deployer
        )
      ]);
      
      expect(block.receipts[0].result).toBe('(ok true)');
      
      // Verify signer was added
      const result = simnet.callReadOnlyFn(
        CONTRACT_NAME,
        'is-authorized-signer',
        [types.principal(signer1)],
        deployer
      );
      
      expect(result.result).toBe('true');
    });

    it('should reject unauthorized user from adding signers', () => {
      const simnet = Clarinet.simnet();
      
      const block = simnet.mineBlock([
        Tx.contractCall(
          CONTRACT_NAME,
          'add-authorized-signer',
          [types.principal(signer2)],
          signer1 // signer1 is not authorized yet
        )
      ]);
      
      expect(block.receipts[0].result).toBe('(err u100)'); // ERR-NOT-AUTHORIZED
    });
  });

  describe('Transaction Proposals', () => {
    it('should allow authorized signer to propose transaction', () => {
      const simnet = Clarinet.simnet();
      
      // Add signer1 first
      simnet.mineBlock([
        Tx.contractCall(
          CONTRACT_NAME,
          'add-authorized-signer',
          [types.principal(signer1)],
          deployer
        )
      ]);
      
      // Propose transaction
      const block = simnet.mineBlock([
        Tx.contractCall(
          CONTRACT_NAME,
          'propose-transaction',
          [
            types.principal(recipient),
            types.uint(1000000), // 1 STX in microSTX
            types.ascii('Test payment')
          ],
          signer1
        )
      ]);
      
      expect(block.receipts[0].result).toBe('(ok u1)'); // Should return transaction ID 1
    });

    it('should reject proposal from unauthorized user', () => {
      const simnet = Clarinet.simnet();
      
      const block = simnet.mineBlock([
        Tx.contractCall(
          CONTRACT_NAME,
          'propose-transaction',
          [
            types.principal(recipient),
            types.uint(1000000),
            types.ascii('Unauthorized payment')
          ],
          signer2 // Not authorized
        )
      ]);
      
      expect(block.receipts[0].result).toBe('(err u100)'); // ERR-NOT-AUTHORIZED
    });
  });

  describe('Transaction Signing', () => {
    it('should allow authorized signer to sign transaction', () => {
      const simnet = Clarinet.simnet();
      
      // Setup: Add signers and create transaction
      simnet.mineBlock([
        Tx.contractCall(CONTRACT_NAME, 'add-authorized-signer', [types.principal(signer1)], deployer),
        Tx.contractCall(CONTRACT_NAME, 'add-authorized-signer', [types.principal(signer2)], deployer)
      ]);
      
      // Propose transaction
      simnet.mineBlock([
        Tx.contractCall(
          CONTRACT_NAME,
          'propose-transaction',
          [types.principal(recipient), types.uint(1000000), types.ascii('Test payment')],
          signer1
        )
      ]);
      
      // Sign transaction
      const block = simnet.mineBlock([
        Tx.contractCall(
          CONTRACT_NAME,
          'sign-transaction',
          [types.uint(1)], // Transaction ID 1
          signer2
        )
      ]);
      
      expect(block.receipts[0].result).toBe('(ok u2)'); // Should return signature count of 2
    });

    it('should prevent double signing', () => {
      const simnet = Clarinet.simnet();
      
      // Setup
      simnet.mineBlock([
        Tx.contractCall(CONTRACT_NAME, 'add-authorized-signer', [types.principal(signer1)], deployer)
      ]);
      
      // Propose transaction (signer1 automatically signs when proposing)
      simnet.mineBlock([
        Tx.contractCall(
          CONTRACT_NAME,
          'propose-transaction',
          [types.principal(recipient), types.uint(1000000), types.ascii('Test payment')],
          signer1
        )
      ]);
      
      // Try to sign again
      const block = simnet.mineBlock([
        Tx.contractCall(
          CONTRACT_NAME,
          'sign-transaction',
          [types.uint(1)],
          signer1 // Same signer trying to sign again
        )
      ]);
      
      expect(block.receipts[0].result).toBe('(err u101)'); // ERR-ALREADY-SIGNED
    });
  });

  describe('Transaction Execution', () => {
    it('should execute transaction with sufficient signatures', () => {
      const simnet = Clarinet.simnet();
      
      // Setup: Add signers
      simnet.mineBlock([
        Tx.contractCall(CONTRACT_NAME, 'add-authorized-signer', [types.principal(signer1)], deployer),
        Tx.contractCall(CONTRACT_NAME, 'add-authorized-signer', [types.principal(signer2)], deployer)
      ]);
      
      // Deposit funds to contract
      simnet.mineBlock([
        Tx.contractCall(
          CONTRACT_NAME,
          'deposit',
          [types.uint(5000000)], // 5 STX
          deployer
        )
      ]);
      
      // Propose transaction (signer1 signs automatically)
      simnet.mineBlock([
        Tx.contractCall(
          CONTRACT_NAME,
          'propose-transaction',
          [types.principal(recipient), types.uint(1000000), types.ascii('Test payment')],
          signer1
        )
      ]);
      
      // Second signature
      simnet.mineBlock([
        Tx.contractCall(CONTRACT_NAME, 'sign-transaction', [types.uint(1)], signer2)
      ]);
      
      // Execute transaction
      const block = simnet.mineBlock([
        Tx.contractCall(
          CONTRACT_NAME,
          'execute-transaction',
          [types.uint(1)],
          deployer
        )
      ]);
      
      expect(block.receipts[0].result).toBe('(ok u1000000)'); // Should return transferred amount
    });

    it('should reject execution with insufficient signatures', () => {
      const simnet = Clarinet.simnet();
      
      // Setup
      simnet.mineBlock([
        Tx.contractCall(CONTRACT_NAME, 'add-authorized-signer', [types.principal(signer1)], deployer)
      ]);
      
      // Deposit funds
      simnet.mineBlock([
        Tx.contractCall(CONTRACT_NAME, 'deposit', [types.uint(5000000)], deployer)
      ]);
      
      // Propose transaction (only 1 signature)
      simnet.mineBlock([
        Tx.contractCall(
          CONTRACT_NAME,
          'propose-transaction',
          [types.principal(recipient), types.uint(1000000), types.ascii('Test payment')],
          signer1
        )
      ]);
      
      // Try to execute with only 1 signature (need 2)
      const block = simnet.mineBlock([
        Tx.contractCall(CONTRACT_NAME, 'execute-transaction', [types.uint(1)], deployer)
      ]);
      
      expect(block.receipts[0].result).toBe('(err u103)'); // ERR-INSUFFICIENT-SIGNATURES
    });
  });

  describe('Transaction Details', () => {
    it('should return correct transaction details', () => {
      const simnet = Clarinet.simnet();
      
      // Setup and create transaction
      simnet.mineBlock([
        Tx.contractCall(CONTRACT_NAME, 'add-authorized-signer', [types.principal(signer1)], deployer)
      ]);
      
      simnet.mineBlock([
        Tx.contractCall(
          CONTRACT_NAME,
          'propose-transaction',
          [types.principal(recipient), types.uint(1000000), types.ascii('Test payment')],
          signer1
        )
      ]);
      
      // Get transaction details
      const result = simnet.callReadOnlyFn(
        CONTRACT_NAME,
        'get-transaction-details',
        [types.uint(1)],
        deployer
      );
      
      expect(result.result).toContain('ready-to-execute: false');
      expect(result.result).toContain('signatures-needed: u1');
    });
  });
});