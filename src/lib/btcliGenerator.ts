import type { BittensorCluster } from './subtensorWs';

export interface BtcliCommandBundle {
  inspectSubnet: string;
  stakeAdd: string;
  setCommitReveal: string;
  setLiquidAlpha: string;
  setTempo: string;
  setImmunity: string;
}

export function generateBtcliCommands(params: {
  cluster: BittensorCluster;
  netuid: number;
  stakeTao: number;
  commitReveal: boolean;
  liquidAlpha: boolean;
  tempo: number;
  immunityPeriod: number;
}): BtcliCommandBundle {
  const networkFlag = params.cluster === 'testnet' ? '--network test' : '--network finney';

  return {
    inspectSubnet: `btcli subnet show --netuid ${params.netuid} ${networkFlag}`,
    stakeAdd: `btcli tx add-stake --netuid ${params.netuid} --hotkey <VALIDATOR_HOTKEY_SS58> --amount-tao ${params.stakeTao} ${networkFlag} --wallet-name <COLDKEY>`,
    setCommitReveal: `btcli tx set-hyperparameter --netuid ${params.netuid} --name commit_reveal_weights_enabled --value ${params.commitReveal ? 1 : 0} ${networkFlag} --wallet-name <OWNER_COLDKEY>`,
    setLiquidAlpha: `btcli tx set-hyperparameter --netuid ${params.netuid} --name liquid_alpha_enabled --value ${params.liquidAlpha ? 1 : 0} ${networkFlag} --wallet-name <OWNER_COLDKEY>`,
    setTempo: `btcli tx set-hyperparameter --netuid ${params.netuid} --name tempo --value ${params.tempo} ${networkFlag} --wallet-name <OWNER_COLDKEY>`,
    setImmunity: `btcli tx set-hyperparameter --netuid ${params.netuid} --name immunity_period --value ${params.immunityPeriod} ${networkFlag} --wallet-name <OWNER_COLDKEY>`,
  };
}
