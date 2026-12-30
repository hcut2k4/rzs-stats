package com.rzs.stats.model.ns;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;

@JsonIgnoreProperties(ignoreUnknown = true)
public class NsDefenseStat {
    public String team__abbrName;
    public int defTotalCatchAllowed;
}
