type Check = { id: string; minutes: number }
type Shard = { suite: string; shard: string; checks: string; minutes: number }

export declare function shard(selected: readonly Check[], suite: string, target?: number, max?: number): Shard[]
export declare function allShards(): Shard[]
